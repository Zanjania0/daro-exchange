export async function onRequestGet(context) {
  const { request, env } = context;
  const id = new URL(request.url).searchParams.get('id');

  if (id) {
    const invoice = await env.DB.prepare(
      `SELECT inv.*, p.manager_name, p.phone, p.address, p.license_code
       FROM invoices inv
       LEFT JOIN pharmacies p ON p.id = inv.pharmacy_id
       WHERE inv.id = ?`
    ).bind(id).first();

    if (!invoice) {
      return Response.json({ error: 'فاکتور یافت نشد' }, { status: 404 });
    }

    const { results: items } = await env.DB.prepare(
      'SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id ASC'
    ).bind(id).all();

    return Response.json({ ...invoice, items });
  }

  const { results } = await env.DB.prepare(
    'SELECT * FROM invoices ORDER BY id DESC'
  ).all();

  return Response.json(results);
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const body = await request.json();

  if (!body.pharmacy_id || !['in', 'out'].includes(body.type) || !Array.isArray(body.items) || body.items.length === 0) {
    return Response.json({ error: 'اطلاعات فاکتور یا اقلام آن ناقص است' }, { status: 400 });
  }

  const pharmacy = await env.DB.prepare('SELECT id, name FROM pharmacies WHERE id = ?')
    .bind(body.pharmacy_id)
    .first();

  if (!pharmacy) {
    return Response.json({ error: 'داروخانه انتخاب‌شده یافت نشد' }, { status: 404 });
  }

  // بررسی موجودی در فاکتور خروجی (تحویل به داروخانه)
  if (body.type === 'out') {
    const qtyByInvId = {};
    for (const item of body.items) {
      if (!item.inventory_id || item.quantity <= 0) {
        return Response.json({ error: 'کالای نامعتبر در فاکتور وجود دارد' }, { status: 400 });
      }
      qtyByInvId[item.inventory_id] = (qtyByInvId[item.inventory_id] || 0) + parseInt(item.quantity, 10);
    }

    for (const [invId, neededQty] of Object.entries(qtyByInvId)) {
      const stock = await env.DB.prepare('SELECT name, quantity FROM inventory WHERE id = ?')
        .bind(invId)
        .first();
      if (!stock) {
        return Response.json({ error: 'یکی از کالاهای انتخاب‌شده در انبار یافت نشد' }, { status: 404 });
      }
      if (stock.quantity < neededQty) {
        return Response.json(
          { error: `موجودی کالای «${stock.name}» کافی نیست (موجود: ${stock.quantity})` },
          { status: 400 }
        );
      }
    }
  }

  const maxInv = await env.DB.prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM invoices').first();
  const invoiceNumber = `EX-${1001 + Number(maxInv?.max_id || 0)}`;

  let totalItems = 0;
  let totalAmount = 0;

  const normalizedItems = body.items.map((item) => {
    const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
    const price = Math.max(0, parseInt(item.unit_price, 10) || 0);
    const lineTotal = qty * price;
    totalItems += qty;
    totalAmount += lineTotal;
    return {
      inventory_id: item.inventory_id ? parseInt(item.inventory_id, 10) : null,
      item_code: item.item_code ? parseInt(item.item_code, 10) : null,
      item_name: (item.item_name || '').trim(),
      quantity: qty,
      expiry_date: (item.expiry_date || '').trim(),
      unit_price: price,
      line_total: lineTotal
    };
  });

  const invInsert = await env.DB.prepare(
    `INSERT INTO invoices (invoice_number, pharmacy_id, pharmacy_name, type, invoice_date, total_items, total_amount, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      invoiceNumber,
      pharmacy.id,
      pharmacy.name,
      body.type,
      (body.invoice_date || '').trim(),
      totalItems,
      totalAmount,
      (body.notes || '').trim()
    )
    .run();

  const invoiceId = invInsert.meta.last_row_id;

  const maxCodeRow = await env.DB.prepare('SELECT COALESCE(MAX(item_code), 1000) AS max_code FROM inventory').first();
  let nextAutoCode = Number(maxCodeRow?.max_code || 1000) + 1;

  const batchStatements = [];

  for (const item of normalizedItems) {
    let finalInvId = item.inventory_id;
    let finalCode = item.item_code;

    if (body.type === 'in') {
      if (finalInvId) {
        batchStatements.push(
          env.DB.prepare(
            "UPDATE inventory SET quantity = quantity + ?, updated_at = datetime('now') WHERE id = ?"
          ).bind(item.quantity, finalInvId)
        );
      } else {
        if (!finalCode) {
          finalCode = nextAutoCode++;
        }
        const newInv = await env.DB.prepare(
          `INSERT INTO inventory (item_code, name, quantity, expiry_date, unit_price, notes)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
          .bind(finalCode, item.item_name, item.quantity, item.expiry_date, item.unit_price, `ورود با فاکتور ${invoiceNumber}`)
          .run();
        finalInvId = newInv.meta.last_row_id;
      }
    } else {
      batchStatements.push(
        env.DB.prepare(
          "UPDATE inventory SET quantity = quantity - ?, updated_at = datetime('now') WHERE id = ?"
        ).bind(item.quantity, finalInvId)
      );
    }

    batchStatements.push(
      env.DB.prepare(
        `INSERT INTO invoice_items (invoice_id, inventory_id, item_code, item_name, quantity, expiry_date, unit_price, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        invoiceId,
        finalInvId,
        finalCode || 0,
        item.item_name,
        item.quantity,
        item.expiry_date,
        item.unit_price,
        item.line_total
      )
    );
  }

  if (batchStatements.length > 0) {
    await env.DB.batch(batchStatements);
  }

  return Response.json({ id: invoiceId, invoice_number: invoiceNumber });
}
