export async function onRequestGet(context) {
  const { env } = context;
  const { results } = await env.DB.prepare(
    'SELECT * FROM inventory ORDER BY item_code ASC, expiry_date ASC'
  ).all();

  const maxRow = await env.DB.prepare(
    'SELECT COALESCE(MAX(item_code), 1000) AS max_code FROM inventory'
  ).first();

  return Response.json({
    items: results,
    nextCode: Number(maxRow?.max_code || 1000) + 1
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const body = await request.json();

  if (!body.name || !body.expiry_date) {
    return Response.json({ error: 'مشخصات کالا و تاریخ انقضا الزامی است' }, { status: 400 });
  }

  let itemCode = parseInt(body.item_code, 10);
  if (!itemCode || Number.isNaN(itemCode)) {
    const maxRow = await env.DB.prepare(
      'SELECT COALESCE(MAX(item_code), 1000) AS max_code FROM inventory'
    ).first();
    itemCode = Number(maxRow?.max_code || 1000) + 1;
  }

  const quantity = Math.max(0, parseInt(body.quantity, 10) || 0);
  const unitPrice = Math.max(0, parseInt(body.unit_price, 10) || 0);

  const res = await env.DB.prepare(
    `INSERT INTO inventory (item_code, name, quantity, expiry_date, unit_price, notes)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(itemCode, body.name.trim(), quantity, body.expiry_date.trim(), unitPrice, (body.notes || '').trim())
    .run();

  return Response.json({ id: res.meta.last_row_id, item_code: itemCode });
}

export async function onRequestPut(context) {
  const { request, env } = context;
  const body = await request.json();

  if (!body.id || !body.name || !body.expiry_date) {
    return Response.json({ error: 'اطلاعات کالا ناقص است' }, { status: 400 });
  }

  const itemCode = parseInt(body.item_code, 10);
  const quantity = Math.max(0, parseInt(body.quantity, 10) || 0);
  const unitPrice = Math.max(0, parseInt(body.unit_price, 10) || 0);

  await env.DB.prepare(
    `UPDATE inventory
     SET item_code = ?, name = ?, quantity = ?, expiry_date = ?, unit_price = ?, notes = ?, updated_at = datetime('now')
     WHERE id = ?`
  )
    .bind(itemCode, body.name.trim(), quantity, body.expiry_date.trim(), unitPrice, (body.notes || '').trim(), body.id)
    .run();

  return Response.json({ ok: true });
}

export async function onRequestDelete(context) {
  const { request, env } = context;
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return Response.json({ error: 'شناسه کالا مشخص نیست' }, { status: 400 });

  await env.DB.prepare('DELETE FROM inventory WHERE id = ?').bind(id).run();
  return Response.json({ ok: true });
}
