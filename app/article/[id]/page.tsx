import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createClient as createPublicClient } from '@supabase/supabase-js'
import { Article } from '@/lib/supabase'
import { ArticleViewTracker } from '@/components/articles/ArticleViewTracker'
import { RegistrationWall } from '@/components/ui/RegistrationWall'
import { SoftRegistrationPrompt } from '@/components/articles/SoftRegistrationPrompt'
import { ArticleAppBar } from '@/components/articles/ArticleAppBar'
import { SaveIntentHandler } from '@/components/articles/SaveIntentHandler'
import { E1ViewReporter } from '@/components/articles/E1ViewReporter'
import { OriginalAbstract } from '@/components/articles/OriginalAbstract'
import { InlineSave } from '@/components/articles/InlineSave'
import { lookupLabels, rankRelated } from '@/lib/articles/related'
import Link from 'next/link'
import type { Metadata } from 'next'
import { getEvidenceBadge } from '@/lib/utils/evidenceBadge'
import { getLabelHue } from '@/lib/constants/labelColors'

type PageProps = {
  params: Promise<{ id: string }>
}

// Supabase Auth outages/slowdowns must not hang this page: it renders
// dynamically on every request (cookies() usage opts it out of ISR caching
// despite generateStaticParams/revalidate below), so an unbounded
// getUser() call here stalls every single page load, not just the first.
// Timing out and treating the request as logged-out only affects the
// registration-wall / soft-prompt UI shown below, not real auth enforcement.
const AUTH_TIMEOUT_MS = 4000

async function getUserWithTimeout(
  supabase: Awaited<ReturnType<typeof createClient>>
): Promise<{ data: { user: Awaited<ReturnType<typeof supabase.auth.getUser>>['data']['user'] } }> {
  const timeout = new Promise<{ data: { user: null } }>((resolve) => {
    setTimeout(() => resolve({ data: { user: null } }), AUTH_TIMEOUT_MS)
  })
  try {
    return await Promise.race([supabase.auth.getUser(), timeout])
  } catch {
    return { data: { user: null } }
  }
}

// Pre-build 100 newest enriched articles at deploy time
export async function generateStaticParams() {
  const supabase = createPublicClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const { data } = await supabase
    .from('articles')
    .select('id')
    .eq('needs_enrichment', false)
    .not('summary', 'is', null)
    .not('clinical_bottom_line', 'is', null)
    .order('publication_date', { ascending: false })
    .limit(100)

  return (data || []).map((article) => ({ id: article.id }))
}

// Allow on-demand generation for articles not in top 100
export const dynamicParams = true

// Revalidate every 24 hours (86400 seconds)
export const revalidate = 86400

async function getArticle(id: string): Promise<Article | null> {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('articles')
    .select('*')
    .eq('id', id)
    .eq('needs_enrichment', false)
    .not('summary', 'is', null)
    .not('clinical_bottom_line', 'is', null)
    .single()

  if (error || !data) {
    return null
  }

  return data as Article
}

// "Keep reading" (seo-002): candidates share the article's specific labels (lib/articles/related.ts), ranked by how
// much they share. Same one query per render as before — 40 light rows instead of 6.
async function getRelatedArticles(labels: string[] | null, currentArticleId: string): Promise<Article[]> {
  const lookup = lookupLabels(labels)
  if (lookup.length === 0) return []

  const supabase = await createClient()

  const { data } = await supabase
    .from('articles')
    .select('id, title, clinical_bottom_line, labels, source_journal, publication_date, strength_of_evidence, authors, article_url, doi, pubmed_id')
    .neq('id', currentArticleId)
    .eq('needs_enrichment', false)
    .not('summary', 'is', null)
    .not('clinical_bottom_line', 'is', null)
    .or('quarantined.is.null,quarantined.eq.false')
    .overlaps('labels', lookup)
    .order('publication_date', { ascending: false })
    .limit(40)

  return rankRelated(labels, currentArticleId, (data || []) as Article[], 4)
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params
  const article = await getArticle(id)

  if (!article) {
    return { title: 'Article Not Found - Vetree' }
  }

  const description = article.clinical_bottom_line
    ? article.clinical_bottom_line.substring(0, 160)
    : article.summary?.substring(0, 160) || 'Veterinary research article on Vetree'

  const shortTitle = article.title.length > 50
    ? article.title.slice(0, 50) + '…'
    : article.title

  return {
    title: shortTitle,
    description,
    alternates: { canonical: `/article/${id}` },
    openGraph: {
      title: article.title,
      description,
      url: `https://vetree.app/article/${id}`,
      siteName: 'Vetree',
      images: [{ url: `https://vetree.app/article/${id}/opengraph-image`, width: 1200, height: 630 }],
      type: 'article',
    },
    twitter: {
      card: 'summary_large_image',
      images: [`https://vetree.app/article/${id}/opengraph-image`],
    },
  }
}

export default async function ArticlePage({ params }: PageProps) {
  const { id } = await params
  const article = await getArticle(id)

  if (!article) notFound()

  const supabase = await createClient()
  const { data: { user } } = await getUserWithTimeout(supabase)
  const isLoggedIn = !!user

  const relatedArticles = await getRelatedArticles(article.labels, article.id)

  const structuredData = {
    "@context": "https://schema.org",
    "@type": "ScholarlyArticle",
    "headline": article.title,
    "description": article.clinical_bottom_line || article.summary,
    "datePublished": article.publication_date,
    "publisher": { "@type": "Organization", "name": article.source_journal || "Unknown Journal" },
    "about": article.labels?.map(label => ({ "@type": "MedicalCondition", "name": label })),
    "url": `https://vetree.app/article/${article.id}`,
    "isAccessibleForFree": true,
    "inLanguage": "en",
  }

  const evidenceBadge = getEvidenceBadge(article.strength_of_evidence, article.labels)
  const evidenceLevel = evidenceBadge.level

  // Estimate read time from summary word count
  const wordCount = article.summary ? article.summary.split(/\s+/).length : 0
  const readMins = Math.max(2, Math.ceil(wordCount / 200))

  // Split summary into paragraphs
  const summaryParagraphs = article.summary
    ? article.summary.split(/\n\n+/).filter(Boolean)
    : []

  // Format publication date
  const pubDate = article.publication_date
    ? new Date(article.publication_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
    : null

  // Primary label for specialty chip
  const primaryLabel = article.labels?.[0] ?? null
  const primaryHue = primaryLabel ? getLabelHue(primaryLabel) : null

  const articleHref = article.article_url || (article.doi ? `https://doi.org/${article.doi}` : null)

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />

      <ArticleViewTracker isLoggedIn={isLoggedIn} />
      <E1ViewReporter articleId={article.id} />
      {!isLoggedIn && <RegistrationWall />}
      <SaveIntentHandler articleId={article.id} relatedArticles={relatedArticles.slice(0, 3)} />

      {/* Article-specific app bar */}
      <ArticleAppBar
        articleId={article.id}
        articleUrl={articleHref}
        articleTitle={article.title}
      />

      {/* Body */}
      <div style={{ maxWidth: 1040, margin: '0 auto', padding: '44px 32px 90px' }}>
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_316px] gap-10 lg:gap-[52px]" style={{ alignItems: 'start' }}>

          {/* ===== MAIN READING COLUMN ===== */}
          <article style={{ minWidth: 0 }}>

            {/* Chips row: specialty + evidence + read time */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
              {primaryLabel && primaryHue && (
                <span className="al-chip" style={{ '--chip-h': primaryHue } as React.CSSProperties}>
                  {primaryLabel}
                </span>
              )}
              <span className="al-ev-chip" data-testid="article-evidence-badge" title={evidenceBadge.tooltip} style={{ '--ev-h': evidenceBadge.hue, '--ev-dot': evidenceBadge.dot } as React.CSSProperties}>
                <span className="al-ev-dot" />
                {evidenceBadge.label}
                <span className="sr-only"> — {evidenceBadge.tooltip}</span>
              </span>
              <span style={{ font: "400 12.5px/1 var(--font-instrument, sans-serif)", color: 'var(--al-mut6)' }}>
                {readMins} min read · distilled by Vetree AI
              </span>
            </div>

            {/* Title */}
            <h1 data-testid="article-title" style={{
              margin: '0 0 18px',
              font: "600 38px/1.18 var(--font-spectral, serif)",
              color: 'var(--al-ink2)', letterSpacing: '-.015em',
            }}>
              {article.title}
            </h1>

            {/* Byline */}
            <p style={{
              margin: '0 0 32px',
              font: "400 14.5px/1.5 var(--font-instrument, sans-serif)",
              color: 'var(--al-mut2)',
            }}>
              {article.authors && <>{article.authors} · </>}
              {article.source_journal && (
                <span style={{ color: 'var(--al-mut3)' }}>{article.source_journal}</span>
              )}
              {pubDate && <> · {pubDate}</>}
            </p>

            {/* Clinical bottom line hero */}
            <div data-testid="clinical-bottom-line" style={{
              background: 'linear-gradient(135deg,rgba(var(--al-acct),0.12),rgba(var(--al-acct),0.04))',
              border: '1px solid rgba(var(--al-acct),0.28)',
              borderRadius: 18, padding: '28px 30px', marginBottom: 38,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 14 }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--al-accent)" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13 2L3 14h7l-1 8 10-12h-7l1-8z"/>
                </svg>
                <span style={{
                  font: "600 11px/1 var(--font-instrument, sans-serif)",
                  letterSpacing: '.15em', textTransform: 'uppercase', color: 'var(--al-accent)',
                }}>
                  Clinical bottom line
                </span>
              </div>
              <p style={{
                margin: 0,
                font: "500 24px/1.5 var(--font-spectral, serif)",
                color: 'var(--al-ink2)', letterSpacing: '-.005em',
              }}>
                {article.clinical_bottom_line}
              </p>
            </div>

            {/* Inline save, right under the bottom line (seo-002) */}
            <InlineSave articleId={article.id} isLoggedIn={isLoggedIn} />

            {/* Summary */}
            {summaryParagraphs.length > 0 && (
              <div style={{ marginBottom: 38 }}>
                <div style={{
                  font: "600 11px/1 var(--font-instrument, sans-serif)",
                  letterSpacing: '.15em', textTransform: 'uppercase',
                  color: 'var(--al-mut4)', marginBottom: 16,
                }}>
                  Summary
                </div>
                {summaryParagraphs.map((para, i) => (
                  <p key={i} style={{
                    margin: i < summaryParagraphs.length - 1 ? '0 0 18px' : 0,
                    font: "400 16.5px/1.75 var(--font-instrument, sans-serif)",
                    color: 'var(--al-body)',
                  }}>
                    {para}
                  </p>
                ))}
              </div>
            )}

            {/* Label chips */}
            {article.labels && article.labels.length > 0 && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 8, marginBottom: 36 }}>
                {article.labels.map(label => {
                  const hue = getLabelHue(label)
                  return (
                    <Link
                      key={label}
                      href={`/?labels=${encodeURIComponent(label)}`}
                      className="al-chip"
                      style={{ '--chip-h': hue, textDecoration: 'none' } as React.CSSProperties}
                    >
                      {label}
                    </Link>
                  )
                })}
              </div>
            )}

            {/* AI disclaimer (verbatim) */}
            <div style={{
              display: 'flex', gap: 13,
              background: 'rgba(var(--al-warnc),0.07)',
              border: '1px solid rgba(var(--al-warnc),0.22)',
              borderRadius: 13, padding: '16px 18px',
            }}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#E0A040" strokeWidth="1.8" style={{ flexShrink: 0, marginTop: 1 }}>
                <circle cx="12" cy="12" r="9"/>
                <path strokeLinecap="round" d="M12 8h.01M11 12h1v4h1"/>
              </svg>
              <p style={{
                margin: 0,
                font: "400 12.5px/1.6 var(--font-instrument, sans-serif)",
                color: 'var(--al-warntext)',
              }}>
                This summary was distilled by AI and may occasionally misinterpret data. Confirm critical details with the primary literature before clinical application.
              </p>
            </div>

            {/* Source abstract, loaded on open — only rendered when one is stored */}
            {article.abstract && (
              <OriginalAbstract
                articleId={article.id}
                pubmedId={article.pubmed_id || null}
                doi={article.doi || null}
                journal={article.source_journal || null}
                year={article.publication_date ? article.publication_date.slice(0, 4) : null}
              />
            )}

            {/* Keep reading (seo-002): in the reading column, so phones reach it right after the article */}
            {relatedArticles.length > 0 && (
              <section data-testid="keep-reading" aria-labelledby="keep-reading-h" style={{ marginTop: 44 }}>
                <h2 id="keep-reading-h" style={{
                  margin: '0 0 16px',
                  font: "600 11px/1 var(--font-instrument, sans-serif)",
                  letterSpacing: '.15em', textTransform: 'uppercase', color: 'var(--al-mut4)',
                }}>
                  Keep reading
                </h2>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {relatedArticles.map(rel => {
                    const relEv = getEvidenceBadge(rel.strength_of_evidence, rel.labels)
                    const relLabel = rel.labels?.find(l => article.labels?.includes(l)) ?? rel.labels?.[0] ?? null
                    return (
                      <Link
                        key={rel.id}
                        href={`/article/${rel.id}`}
                        data-testid="keep-reading-item"
                        style={{
                          display: 'block', textDecoration: 'none',
                          background: 'var(--al-card)', border: '1px solid rgba(var(--al-line),0.1)',
                          borderRadius: 14, padding: '16px 18px',
                        }}
                      >
                        <p style={{
                          margin: '0 0 6px',
                          font: "600 15.5px/1.4 var(--font-spectral, serif)", color: 'var(--al-ink2)',
                        }}>
                          {rel.title}
                        </p>
                        {rel.clinical_bottom_line && (
                          <p style={{
                            margin: '0 0 9px',
                            font: "400 13.5px/1.5 var(--font-instrument, sans-serif)", color: 'var(--al-body)',
                            display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                          }}>
                            {rel.clinical_bottom_line}
                          </p>
                        )}
                        <div style={{ font: "400 11.5px/1.3 var(--font-instrument, sans-serif)", color: 'var(--al-mut4)' }}>
                          <span style={{ color: relEv.hue }}>{relEv.label}</span>
                          {relLabel && <> · {relLabel}</>}
                          {rel.source_journal && <> · {rel.source_journal}</>}
                        </div>
                      </Link>
                    )
                  })}
                </div>
              </section>
            )}
          </article>

          {/* ===== STICKY RAIL ===== */}
          <aside style={{ position: 'sticky', top: 96, display: 'flex', flexDirection: 'column', gap: 16 }}>

            {/* Read full article button */}
            {articleHref ? (
              <a
                href={articleHref}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 9,
                  background: 'var(--al-accent)', color: 'var(--al-onaccent)',
                  borderRadius: 12, padding: 15,
                  font: "600 14.5px/1 var(--font-instrument, sans-serif)",
                  textDecoration: 'none',
                }}
              >
                Read full article
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7 17L17 7M9 7h8v8"/>
                </svg>
              </a>
            ) : (
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: 'rgba(var(--al-acct),0.15)', color: 'var(--al-mut3)',
                borderRadius: 12, padding: 15,
                font: "600 14.5px/1 var(--font-instrument, sans-serif)",
              }}>
                Full article unavailable
              </div>
            )}

            {/* Citation card */}
            <div style={{
              background: 'var(--al-card)', border: '1px solid rgba(var(--al-line),0.1)',
              borderRadius: 16, padding: '20px 22px',
            }}>
              <div style={{
                font: "600 10.5px/1 var(--font-instrument, sans-serif)",
                letterSpacing: '.14em', textTransform: 'uppercase',
                color: 'var(--al-mut4)', marginBottom: 16,
              }}>
                Citation
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
                {article.source_journal && (
                  <div>
                    <div style={{ font: "500 11px/1 var(--font-instrument, sans-serif)", color: 'var(--al-mut6)', marginBottom: 3 }}>Journal</div>
                    <div style={{ font: "italic 500 14px/1.35 var(--font-spectral, serif)", color: 'var(--al-ink4)' }}>
                      {article.source_journal}
                    </div>
                  </div>
                )}
                {pubDate && (
                  <div>
                    <div style={{ font: "500 11px/1 var(--font-instrument, sans-serif)", color: 'var(--al-mut6)', marginBottom: 3 }}>Published</div>
                    <div style={{ font: "400 13.5px/1.35 var(--font-instrument, sans-serif)", color: 'var(--al-body)' }}>
                      {pubDate}
                    </div>
                  </div>
                )}
                {article.doi && (
                  <div>
                    <div style={{ font: "500 11px/1 var(--font-instrument, sans-serif)", color: 'var(--al-mut6)', marginBottom: 3 }}>DOI</div>
                    <a
                      href={`https://doi.org/${article.doi}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ font: "400 13px/1.35 var(--font-instrument, sans-serif)", color: 'var(--al-accent)', wordBreak: 'break-all' }}
                    >
                      {article.doi}
                    </a>
                  </div>
                )}
                {!article.doi && article.pubmed_id && (
                  <div>
                    <div style={{ font: "500 11px/1 var(--font-instrument, sans-serif)", color: 'var(--al-mut6)', marginBottom: 3 }}>PubMed</div>
                    <a
                      href={`https://pubmed.ncbi.nlm.nih.gov/${article.pubmed_id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ font: "400 13px/1.35 var(--font-instrument, sans-serif)", color: 'var(--al-accent)' }}
                    >
                      {article.pubmed_id}
                    </a>
                  </div>
                )}
              </div>
            </div>

            {/* Evidence explainer card */}
            <div style={{
              background: 'var(--al-card)',
              border: `1px solid rgba(${hexToRgb(evidenceBadge.dot)},0.22)`,
              borderRadius: 16, padding: '20px 22px',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 11 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: evidenceBadge.dot, flexShrink: 0 }} />
                <span style={{
                  font: "600 12.5px/1 var(--font-instrument, sans-serif)",
                  color: evidenceBadge.hue,
                }}>
                  {evidenceBadge.label}
                </span>
              </div>
              <p style={{
                margin: 0,
                font: "400 13px/1.6 var(--font-instrument, sans-serif)",
                color: 'var(--al-mut1)',
              }}>
                {evidenceBadge.tooltip}
              </p>
            </div>

          </aside>
        </div>
      </div>

      {!isLoggedIn && <SoftRegistrationPrompt labels={article.labels} />}
    </>
  )
}

// Utility: convert hex like "#8FD65E" to "143,214,94" for rgba()
function hexToRgb(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `${r},${g},${b}`
}
