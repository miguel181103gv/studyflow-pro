import { NextResponse } from 'next/server';
import { createServerSupabase } from '@/lib/supabase/server';

export async function POST(request: Request) {
  const url = new URL(request.url);
  try {
    const formData = await request.formData();
    const email = String(formData.get('email') || '').trim();
    const password = String(formData.get('password') || '');

    if (!email || !password) {
      return NextResponse.redirect(
        new URL('/login?error=missing_credentials', url.origin),
        { status: 303 }
      );
    }

    const supabase = await createServerSupabase();
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      return NextResponse.redirect(
        new URL(`/login?error=${encodeURIComponent(error.message)}`, url.origin),
        { status: 303 }
      );
    }

    return NextResponse.redirect(new URL('/', url.origin), { status: 303 });
  } catch {
    return NextResponse.redirect(
      new URL('/login?error=auth_failed', url.origin),
      { status: 303 }
    );
  }
}
