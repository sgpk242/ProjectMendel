import { after, NextResponse } from 'next/server';

import { runCompanyProfile } from '@/lib/company-site/run';
import { createClient } from '@/lib/supabase/server';

export const maxDuration = 300;

/**
 * POST /api/companies/[id]/profile — rebuild a company's profile from its
 * website, in the background (202). Fields edited by hand are kept. 400
 * when the company has no website. Allowed while a run shows as going, so a
 * run cut off by a server restart can be started again.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: company, error } = await supabase.from('companies').select('id, website').eq('id', id).maybeSingle();
  if (error) return NextResponse.json({ error: `Failed to load company: ${error.message}` }, { status: 500 });
  if (!company) return NextResponse.json({ error: 'Company not found' }, { status: 404 });
  if (!company.website) return NextResponse.json({ error: 'Add the company’s website first' }, { status: 400 });

  const { error: updateError } = await supabase
    .from('companies')
    .update({ profile_status: 'pending', profile_error: null })
    .eq('id', id);
  if (updateError) return NextResponse.json({ error: `Failed to start: ${updateError.message}` }, { status: 500 });

  after(() => runCompanyProfile(supabase, user.id, id));
  return NextResponse.json({ status: 'pending' }, { status: 202 });
}
