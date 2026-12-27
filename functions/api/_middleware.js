export async function getAuthToken(password) {
  const data = new TextEncoder().encode(password + ':daro-exchange-v1');
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function getCookie(request, name) {
  const cookieHeader = request.headers.get('Cookie') || '';
  for (const pair of cookieHeader.split(';')) {
    const [k, ...v] = pair.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);

  if (url.pathname === '/api/auth') {
    return next();
  }

  const expectedPass = env.ACCESS_PASSWORD || '1405';
  const expectedToken = await getAuthToken(expectedPass);
  const token = getCookie(request, 'daro_auth');

  if (!token || token !== expectedToken) {
    return Response.json({ error: 'لطفاً ابتدا وارد حساب کاربری شوید' }, { status: 401 });
  }

  return next();
}
