import { getAuthToken } from './_middleware.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const expectedPass = env.ACCESS_PASSWORD || '1405';
  const expectedToken = await getAuthToken(expectedPass);
  const cookieHeader = request.headers.get('Cookie') || '';
  const isLoggedIn = cookieHeader.includes(`daro_auth=${expectedToken}`);
  return Response.json({ authenticated: isLoggedIn });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const body = await request.json();
  const expectedPass = env.ACCESS_PASSWORD || '1405';

  if (!body.password || body.password !== expectedPass) {
    return Response.json({ error: 'رمز عبور اشتباه است' }, { status: 401 });
  }

  const token = await getAuthToken(expectedPass);
  const isHttps = new URL(request.url).protocol === 'https:';
  const cookieFlags = `Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${isHttps ? '; Secure' : ''}`;

  return new Response(JSON.stringify({ ok: true }), {
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': `daro_auth=${token}; ${cookieFlags}`
    }
  });
}

export async function onRequestDelete() {
  return new Response(JSON.stringify({ ok: true }), {
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': 'daro_auth=; Path=/; HttpOnly; Max-Age=0'
    }
  });
}
