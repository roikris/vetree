export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient()

    // Check admin authorization
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
    }

    const { data: roleData } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id)
      .single()

    if (roleData?.role !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 })
    }

    const body = await request.json().catch(() => ({}))
    const dryRun = body.dry_run === true

    // Trigger digest send with server-side DIGEST_SECRET. A server-side fetch is non-browser traffic, which Vercel
    // Bot Protection challenges (sec-005): it carries the automation bypass secret (a Vercel system env var), so the
    // URL is pinned to production and redirects are refused — the secret never goes anywhere else.
    const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET
    if (!bypass) throw new Error('VERCEL_AUTOMATION_BYPASS_SECRET is not set (needed past Bot Protection)')
    const digestResponse = await fetch('https://vetree.app/api/digest/send', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.DIGEST_SECRET}`,
        'Content-Type': 'application/json',
        'x-vercel-protection-bypass': bypass,
      },
      redirect: 'error',
      body: JSON.stringify({ triggered_by: 'admin-manual', dry_run: dryRun })
    })

    if (!digestResponse.ok) {
      const errorText = await digestResponse.text()
      throw new Error(`Digest API error: ${errorText}`)
    }

    const result = await digestResponse.json()

    return NextResponse.json(result)

  } catch (error) {
    console.error('[admin/trigger-digest] Error:', error)
    return NextResponse.json(
      { error: 'Failed to trigger digest', details: String(error) },
      { status: 500 }
    )
  }
}
