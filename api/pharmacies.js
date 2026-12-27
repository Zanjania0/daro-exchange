export async function onRequestGet(context) {
  const { env } = context;
  const { results } = await env.DB.prepare(
    `SELECT p.*, COUNT(i.id) AS invoice_count
     FROM pharmacies p
     LEFT JOIN invoices i ON i.pharmacy_id = p.id
     GROUP BY p.id
     ORDER BY p.id DESC`
  ).all();

  return Response.json(results);
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const body = await request.json();

  if (!body.name) {
    return Response.json({ error: 'نام داروخانه الزامی است' }, { status: 400 });
  }

  const res = await env.DB.prepare(
    `INSERT INTO pharmacies (name, manager_name, phone, license_code, address, notes)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(
      body.name.trim(),
      (body.manager_name || '').trim(),
      (body.phone || '').trim(),
      (body.license_code || '').trim(),
      (body.address || '').trim(),
      (body.notes || '').trim()
    )
    .run();

  return Response.json({ id: res.meta.last_row_id });
}

export async function onRequestPut(context) {
  const { request, env } = context;
  const body = await request.json();

  if (!body.id || !body.name) {
    return Response.json({ error: 'اطلاعات داروخانه ناقص است' }, { status: 400 });
  }

  await env.DB.prepare(
    `UPDATE pharmacies
     SET name = ?, manager_name = ?, phone = ?, license_code = ?, address = ?, notes = ?
     WHERE id = ?`
  )
    .bind(
      body.name.trim(),
      (body.manager_name || '').trim(),
      (body.phone || '').trim(),
      (body.license_code || '').trim(),
      (body.address || '').trim(),
      (body.notes || '').trim(),
      body.id
    )
    .run();

  return Response.json({ ok: true });
}

export async function onRequestDelete(context) {
  const { request, env } = context;
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return Response.json({ error: 'شناسه داروخانه مشخص نیست' }, { status: 400 });

  const existing = await env.DB.prepare(
    'SELECT COUNT(*) AS cnt FROM invoices WHERE pharmacy_id = ?'
  ).bind(id).first();

  if (existing && existing.cnt > 0) {
    return Response.json(
      { error: 'این داروخانه دارای فاکتور ثبت‌شده است و امکان حذف آن وجود ندارد' },
      { status: 400 }
    );
  }

  await env.DB.prepare('DELETE FROM pharmacies WHERE id = ?').bind(id).run();
  return Response.json({ ok: true });
}
