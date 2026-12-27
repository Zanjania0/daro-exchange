const OWN_PHARMACY_NAME = 'داروخانه دکتر دهستانی اردکانی';

let inventoryList = [];
let nextAutoCode = 1001;
let pharmaciesList = [];
let invoicesList = [];
let draftItems = [];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatNum(n) {
  return Number(n || 0).toLocaleString('fa-IR');
}

function normalizeDigits(str) {
  const persian = '۰۱۲۳۴۵۶۷۸۹';
  const arabic = '٠١٢٣٤٥٦٧٨٩';
  return String(str || '').replace(/[۰-۹٠-٩]/g, (d) => {
    const p = persian.indexOf(d);
    if (p !== -1) return String(p);
    return String(arabic.indexOf(d));
  });
}

function getTodayJalali() {
  const fmt = new Intl.DateTimeFormat('en-US-u-ca-persian', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const parts = fmt.formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year').value;
  const m = parts.find((p) => p.type === 'month').value;
  const d = parts.find((p) => p.type === 'day').value;
  return normalizeDigits(`${y}/${m}/${d}`);
}

function jalaliToGregorian(jy, jm, jd) {
  let gy = jy <= 979 ? 621 : 1600;
  jy -= jy <= 979 ? 0 : 979;
  let days =
    365 * jy +
    Math.floor(jy / 33) * 8 +
    Math.floor(((jy % 33) + 3) / 4) +
    78 +
    jd +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  gy += 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  gy += Math.floor((days - 1) / 365);
  if (days > 365) days = (days - 1) % 365;
  let gd = days + 1;
  const sal_a = [
    0, 31,
    (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0 ? 29 : 28,
    31, 30, 31, 30, 31, 31, 30, 31, 30, 31
  ];
  let gm = 0;
  for (gm = 0; gm < 13 && gd > sal_a[gm]; gm++) {
    gd -= sal_a[gm];
  }
  return new Date(gy, gm - 1, gd);
}

function getDaysUntilExpiry(dateStr) {
  const clean = normalizeDigits(dateStr).replace(/-/g, '/').trim();
  const parts = clean.split('/').map((x) => parseInt(x, 10));
  if (parts.length < 2 || parts.some(Number.isNaN)) return null;
  const year = parts[0];
  const month = parts[1];
  const day = parts[2] || 28;

  let targetDate;
  if (year < 1700) {
    targetDate = jalaliToGregorian(year, month, day);
  } else {
    targetDate = new Date(year, month - 1, day);
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  targetDate.setHours(0, 0, 0, 0);
  return Math.ceil((targetDate - today) / (1000 * 60 * 60 * 24));
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && url !== '/api/auth') {
    showLogin();
    throw new Error('Unauthorized');
  }
  if (!res.ok) {
    throw new Error(data.error || 'خطا در ارتباط با سرور');
  }
  return data;
}

// --- احراز هویت ---
function showLogin() {
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('app-wrapper').classList.add('hidden');
}

function showApp() {
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app-wrapper').classList.remove('hidden');
}

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('login-error');
  errEl.classList.add('hidden');
  try {
    const password = document.getElementById('login-password').value;
    await api('/api/auth', { method: 'POST', body: JSON.stringify({ password }) });
    showApp();
    await loadAllData();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

async function logout() {
  await api('/api/auth', { method: 'DELETE' });
  showLogin();
}

// --- ناوبری بین تب‌ها ---
function switchTab(tabName) {
  document.querySelectorAll('.tab-section').forEach((el) => el.classList.add('hidden'));
  document.getElementById(`tab-${tabName}`).classList.remove('hidden');

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const isActive = btn.dataset.tab === tabName;
    btn.classList.toggle('border-emerald-600', isActive);
    btn.classList.toggle('text-emerald-700', isActive);
    btn.classList.toggle('border-transparent', !isActive);
    btn.classList.toggle('text-slate-500', !isActive);
  });

  if (tabName === 'new-invoice') {
    populateInvoiceSelectors();
  }
}

// --- بارگذاری داده‌ها ---
async function loadAllData() {
  document.getElementById('inv-date').value = getTodayJalali();
  await Promise.all([loadInventory(), loadPharmacies(), loadInvoices()]);
}

async function loadInventory() {
  const data = await api('/api/inventory');
  inventoryList = data.items || [];
  nextAutoCode = data.nextCode || 1001;
  renderInventory();
  populateInvoiceSelectors();
}

async function loadPharmacies() {
  pharmaciesList = await api('/api/pharmacies');
  renderPharmacies();
  populateInvoiceSelectors();
}

async function loadInvoices() {
  invoicesList = await api('/api/invoices');
  renderInvoices();
}

// --- رندر جدول انبار ---
function renderInventory() {
  const search = normalizeDigits(document.getElementById('inv-search').value).trim().toLowerCase();
  const filter = document.getElementById('inv-filter').value;

  let totalQty = 0;
  let nearCount = 0;
  let expiredCount = 0;

  inventoryList.forEach((item) => {
    totalQty += item.quantity;
    const days = getDaysUntilExpiry(item.expiry_date);
    if (days !== null) {
      if (days < 0) expiredCount++;
      else if (days <= 90) nearCount++;
    }
  });

  document.getElementById('stat-total-rows').textContent = formatNum(inventoryList.length);
  document.getElementById('stat-total-qty').textContent = formatNum(totalQty);
  document.getElementById('stat-near-expiry').textContent = formatNum(nearCount);
  document.getElementById('stat-expired').textContent = formatNum(expiredCount);

  const filtered = inventoryList.filter((item) => {
    const matchesSearch =
      !search ||
      String(item.item_code).includes(search) ||
      item.name.toLowerCase().includes(search);

    if (!matchesSearch) return false;
    const days = getDaysUntilExpiry(item.expiry_date);
    if (filter === 'near') return days !== null && days >= 0 && days <= 90;
    if (filter === 'expired') return days !== null && days < 0;
    if (filter === 'available') return item.quantity > 0;
    return true;
  });

  const tbody = document.getElementById('inventory-tbody');
  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="text-center py-8 text-slate-400">موردی یافت نشد</td></tr>';
    return;
  }

  tbody.innerHTML = filtered
    .map((item, idx) => {
      const days = getDaysUntilExpiry(item.expiry_date);
      let badge = '';
      if (days !== null) {
        if (days < 0) badge = '<span class="mr-2 px-2 py-0.5 text-xs rounded-full bg-red-100 text-red-700">منقضی شده</span>';
        else if (days <= 90) badge = `<span class="mr-2 px-2 py-0.5 text-xs rounded-full bg-amber-100 text-amber-800">${formatNum(days)} روز مانده</span>`;
        else badge = '<span class="mr-2 px-2 py-0.5 text-xs rounded-full bg-emerald-50 text-emerald-700">معتبر</span>';
      }

      return `
        <tr class="hover:bg-slate-50">
          <td class="px-4 py-3 text-slate-500">${formatNum(idx + 1)}</td>
          <td class="px-4 py-3 font-semibold ltr-num">${escapeHtml(item.item_code)}</td>
          <td class="px-4 py-3 font-medium text-slate-800">
            ${escapeHtml(item.name)}
            ${item.notes ? `<div class="text-xs text-slate-400 mt-0.5">${escapeHtml(item.notes)}</div>` : ''}
          </td>
          <td class="px-4 py-3 font-bold ${item.quantity === 0 ? 'text-red-500' : 'text-slate-800'}">${formatNum(item.quantity)}</td>
          <td class="px-4 py-3">
            <span class="ltr-num font-medium">${escapeHtml(item.expiry_date)}</span>
            ${badge}
          </td>
          <td class="px-4 py-3">${formatNum(item.unit_price)}</td>
          <td class="px-4 py-3 text-center whitespace-nowrap space-x-1 space-x-reverse">
            <button onclick="openBatchModal(${item.id})" title="ثبت تاریخ انقضای جدید با همین کد" class="px-2 py-1 text-xs rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100">+ انقضای جدید</button>
            <button onclick="openItemModal(${item.id})" class="px-2 py-1 text-xs rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200">ویرایش</button>
            <button onclick="deleteItem(${item.id})" class="px-2 py-1 text-xs rounded-lg bg-red-50 text-red-600 hover:bg-red-100">حذف</button>
          </td>
        </tr>
      `;
    })
    .join('');
}

// --- مودال کالا ---
function openItemModal(id = null) {
  document.getElementById('modal-backdrop').classList.remove('hidden');
  document.getElementById('item-modal').classList.remove('hidden');
  document.getElementById('pharmacy-modal').classList.add('hidden');

  if (id) {
    const item = inventoryList.find((x) => x.id === id);
    document.getElementById('item-modal-title').textContent = 'ویرایش کالای انبار';
    document.getElementById('item-id').value = item.id;
    document.getElementById('item-code').value = item.item_code;
    document.getElementById('item-name').value = item.name;
    document.getElementById('item-qty').value = item.quantity;
    document.getElementById('item-expiry').value = item.expiry_date;
    document.getElementById('item-price').value = item.unit_price;
    document.getElementById('item-notes').value = item.notes || '';
  } else {
    document.getElementById('item-modal-title').textContent = 'ثبت کالای جدید';
    document.getElementById('item-form').reset();
    document.getElementById('item-id').value = '';
    document.getElementById('item-code').value = nextAutoCode;
    document.getElementById('item-price').value = 0;
  }
}

function openBatchModal(sourceId) {
  const item = inventoryList.find((x) => x.id === sourceId);
  openItemModal(null);
  document.getElementById('item-modal-title').textContent = 'ثبت سری/تاریخ انقضای جدید برای کالا';
  document.getElementById('item-code').value = item.item_code;
  document.getElementById('item-name').value = item.name;
  document.getElementById('item-price').value = item.unit_price;
}

document.getElementById('item-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('item-id').value;
  const payload = {
    id: id ? parseInt(id, 10) : undefined,
    item_code: parseInt(document.getElementById('item-code').value, 10),
    name: document.getElementById('item-name').value,
    quantity: parseInt(document.getElementById('item-qty').value, 10),
    expiry_date: normalizeDigits(document.getElementById('item-expiry').value),
    unit_price: parseInt(document.getElementById('item-price').value, 10) || 0,
    notes: document.getElementById('item-notes').value
  };

  try {
    await api('/api/inventory', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(payload)
    });
    closeModals();
    await loadInventory();
  } catch (err) {
    alert(err.message);
  }
});

async function deleteItem(id) {
  if (!confirm('آیا از حذف این کالا از انبار مطمئن هستید؟')) return;
  try {
    await api(`/api/inventory?id=${id}`, { method: 'DELETE' });
    await loadInventory();
  } catch (err) {
    alert(err.message);
  }
}

// --- داروخانه‌ها ---
function renderPharmacies() {
  const grid = document.getElementById('pharmacies-grid');
  if (pharmaciesList.length === 0) {
    grid.innerHTML = '<div class="col-span-full bg-white p-8 rounded-2xl text-center text-slate-400 border border-slate-200">هنوز داروخانه‌ای ثبت نشده است</div>';
    return;
  }

  grid.innerHTML = pharmaciesList
    .map((p) => `
      <div class="bg-white p-5 rounded-2xl border border-slate-200 flex flex-col justify-between gap-4">
        <div class="space-y-2">
          <div class="flex items-start justify-between gap-2">
            <h3 class="font-bold text-slate-800">${escapeHtml(p.name)}</h3>
            <span class="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${formatNum(p.invoice_count)} فاکتور</span>
          </div>
          ${p.manager_name ? `<p class="text-xs text-slate-600">مسئول: ${escapeHtml(p.manager_name)}</p>` : ''}
          ${p.phone ? `<p class="text-xs text-slate-600">تلفن: <span class="ltr-num">${escapeHtml(p.phone)}</span></p>` : ''}
          ${p.license_code ? `<p class="text-xs text-slate-500">کد مجوز: ${escapeHtml(p.license_code)}</p>` : ''}
          ${p.address ? `<p class="text-xs text-slate-500">آدرس: ${escapeHtml(p.address)}</p>` : ''}
        </div>
        <div class="flex justify-between items-center pt-3 border-t border-slate-100">
          <button onclick="startInvoiceForPharmacy(${p.id})" class="text-xs font-semibold text-emerald-700 hover:underline">
            + صدور فاکتور تبادل
          </button>
          <div class="space-x-1 space-x-reverse">
            <button onclick="openPharmacyModal(${p.id})" class="px-2.5 py-1 text-xs rounded-lg bg-slate-100 hover:bg-slate-200">ویرایش</button>
            <button onclick="deletePharmacy(${p.id})" class="px-2.5 py-1 text-xs rounded-lg bg-red-50 text-red-600 hover:bg-red-100">حذف</button>
          </div>
        </div>
      </div>
    `)
    .join('');
}

function openPharmacyModal(id = null) {
  document.getElementById('modal-backdrop').classList.remove('hidden');
  document.getElementById('pharmacy-modal').classList.remove('hidden');
  document.getElementById('item-modal').classList.add('hidden');

  if (id) {
    const p = pharmaciesList.find((x) => x.id === id);
    document.getElementById('pharmacy-modal-title').textContent = 'ویرایش اطلاعات داروخانه';
    document.getElementById('pharm-id').value = p.id;
    document.getElementById('pharm-name').value = p.name;
    document.getElementById('pharm-manager').value = p.manager_name || '';
    document.getElementById('pharm-phone').value = p.phone || '';
    document.getElementById('pharm-license').value = p.license_code || '';
    document.getElementById('pharm-address').value = p.address || '';
    document.getElementById('pharm-notes').value = p.notes || '';
  } else {
    document.getElementById('pharmacy-modal-title').textContent = 'ثبت داروخانه همکار';
    document.getElementById('pharmacy-form').reset();
    document.getElementById('pharm-id').value = '';
  }
}

document.getElementById('pharmacy-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('pharm-id').value;
  const payload = {
    id: id ? parseInt(id, 10) : undefined,
    name: document.getElementById('pharm-name').value,
    manager_name: document.getElementById('pharm-manager').value,
    phone: document.getElementById('pharm-phone').value,
    license_code: document.getElementById('pharm-license').value,
    address: document.getElementById('pharm-address').value,
    notes: document.getElementById('pharm-notes').value
  };

  try {
    await api('/api/pharmacies', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(payload)
    });
    closeModals();
    await loadPharmacies();
  } catch (err) {
    alert(err.message);
  }
});

async function deletePharmacy(id) {
  if (!confirm('آیا از حذف این داروخانه مطمئن هستید؟')) return;
  try {
    await api(`/api/pharmacies?id=${id}`, { method: 'DELETE' });
    await loadPharmacies();
  } catch (err) {
    alert(err.message);
  }
}

function closeModals() {
  document.getElementById('modal-backdrop').classList.add('hidden');
  document.getElementById('item-modal').classList.add('hidden');
  document.getElementById('pharmacy-modal').classList.add('hidden');
}

// --- صدور فاکتور تبادل ---
function startInvoiceForPharmacy(pharmacyId) {
  switchTab('new-invoice');
  document.getElementById('inv-pharmacy').value = pharmacyId;
}

function populateInvoiceSelectors() {
  const pharmSelect = document.getElementById('inv-pharmacy');
  const prevPharm = pharmSelect.value;
  pharmSelect.innerHTML = pharmaciesList.length
    ? pharmaciesList.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('')
    : '<option value="">ابتدا داروخانه ثبت کنید</option>';
  if (prevPharm) pharmSelect.value = prevPharm;

  const type = document.getElementById('inv-type').value;
  const itemSelect = document.getElementById('draft-select-item');
  const selectable = type === 'out' ? inventoryList.filter((i) => i.quantity > 0) : inventoryList;

  itemSelect.innerHTML = selectable.length
    ? selectable
        .map(
          (i) =>
            `<option value="${i.id}">[${i.item_code}] ${escapeHtml(i.name)} | انقضا: ${escapeHtml(i.expiry_date)} | موجودی: ${i.quantity}</option>`
        )
        .join('')
    : '<option value="">کالایی موجود نیست</option>';

  onSelectDraftInventoryItem();
}

function onInvoiceTypeChange() {
  const type = document.getElementById('inv-type').value;
  const toggleWrap = document.getElementById('in-new-toggle-wrap');
  const isNewCheckbox = document.getElementById('in-is-new-item');

  if (type === 'in') {
    toggleWrap.classList.remove('hidden');
  } else {
    toggleWrap.classList.add('hidden');
    isNewCheckbox.checked = false;
    onInModeToggle();
  }
  draftItems = [];
  renderDraftItems();
  populateInvoiceSelectors();
}

function onInModeToggle() {
  const isNew = document.getElementById('in-is-new-item').checked;
  document.getElementById('picker-existing').classList.toggle('hidden', isNew);
  document.getElementById('picker-new').classList.toggle('hidden', !isNew);
  if (isNew) {
    document.getElementById('new-draft-code').value = nextAutoCode;
  }
}

function onSelectDraftInventoryItem() {
  const id = parseInt(document.getElementById('draft-select-item').value, 10);
  const item = inventoryList.find((x) => x.id === id);
  if (item) {
    document.getElementById('draft-price').value = item.unit_price || 0;
  }
}

function addExistingItemToDraft() {
  const id = parseInt(document.getElementById('draft-select-item').value, 10);
  const qty = parseInt(document.getElementById('draft-qty').value, 10) || 1;
  const price = parseInt(document.getElementById('draft-price').value, 10) || 0;
  const item = inventoryList.find((x) => x.id === id);
  if (!item) return alert('لطفاً یک کالا انتخاب کنید');

  if (document.getElementById('inv-type').value === 'out') {
    const alreadyInDraft = draftItems
      .filter((d) => d.inventory_id === item.id)
      .reduce((acc, d) => acc + d.quantity, 0);
    if (alreadyInDraft + qty > item.quantity) {
      return alert(`موجودی این کالا کافی نیست (موجودی کل: ${item.quantity})`);
    }
  }

  draftItems.push({
    inventory_id: item.id,
    item_code: item.item_code,
    item_name: item.name,
    expiry_date: item.expiry_date,
    quantity: qty,
    unit_price: price
  });
  renderDraftItems();
}

function addNewItemToDraft() {
  const code = parseInt(document.getElementById('new-draft-code').value, 10) || null;
  const name = document.getElementById('new-draft-name').value.trim();
  const expiry = normalizeDigits(document.getElementById('new-draft-expiry').value).trim();
  const qty = parseInt(document.getElementById('new-draft-qty').value, 10) || 1;
  const price = parseInt(document.getElementById('new-draft-price').value, 10) || 0;

  if (!name || !expiry) return alert('مشخصات کالا و تاریخ انقضا الزامی است');

  draftItems.push({
    inventory_id: null,
    item_code: code,
    item_name: name,
    expiry_date: expiry,
    quantity: qty,
    unit_price: price
  });

  document.getElementById('new-draft-name').value = '';
  document.getElementById('new-draft-expiry').value = '';
  document.getElementById('new-draft-code').value = code ? code + 1 : '';
  renderDraftItems();
}

function removeDraftItem(idx) {
  draftItems.splice(idx, 1);
  renderDraftItems();
}

function renderDraftItems() {
  const tbody = document.getElementById('draft-tbody');
  let totalQty = 0;
  let totalAmount = 0;

  if (draftItems.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="text-center py-6 text-slate-400">هنوز قلمی به فاکتور اضافه نشده است</td></tr>';
  } else {
    tbody.innerHTML = draftItems
      .map((item, idx) => {
        const lineTotal = item.quantity * item.unit_price;
        totalQty += item.quantity;
        totalAmount += lineTotal;
        return `
          <tr>
            <td class="px-4 py-2.5">${formatNum(idx + 1)}</td>
            <td class="px-4 py-2.5 ltr-num">${item.item_code || 'اتوماتیک'}</td>
            <td class="px-4 py-2.5 font-medium">${escapeHtml(item.item_name)}</td>
            <td class="px-4 py-2.5 ltr-num">${escapeHtml(item.expiry_date)}</td>
            <td class="px-4 py-2.5 font-bold">${formatNum(item.quantity)}</td>
            <td class="px-4 py-2.5">${formatNum(item.unit_price)}</td>
            <td class="px-4 py-2.5 font-semibold">${formatNum(lineTotal)}</td>
            <td class="px-4 py-2.5 text-center">
              <button onclick="removeDraftItem(${idx})" class="text-red-500 hover:text-red-700 text-xs">حذف</button>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  document.getElementById('draft-total-qty').textContent = formatNum(totalQty);
  document.getElementById('draft-total-amount').textContent = formatNum(totalAmount);
}

async function submitInvoice() {
  const pharmacyId = parseInt(document.getElementById('inv-pharmacy').value, 10);
  if (!pharmacyId) return alert('لطفاً داروخانه طرف تبادل را انتخاب کنید');
  if (draftItems.length === 0) return alert('فاکتور خالی است');

  const payload = {
    pharmacy_id: pharmacyId,
    type: document.getElementById('inv-type').value,
    invoice_date: normalizeDigits(document.getElementById('inv-date').value) || getTodayJalali(),
    notes: document.getElementById('inv-notes').value,
    items: draftItems
  };

  try {
    const res = await api('/api/invoices', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    draftItems = [];
    document.getElementById('inv-notes').value = '';
    renderDraftItems();
    await loadAllData();
    alert(`فاکتور با شماره ${res.invoice_number} با موفقیت ثبت شد!`);
    await printInvoice(res.id);
  } catch (err) {
    alert(err.message);
  }
}

// --- سوابق فاکتورها ---
function renderInvoices() {
  const tbody = document.getElementById('invoices-tbody');
  if (invoicesList.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="text-center py-8 text-slate-400">هیچ فاکتوری ثبت نشده است</td></tr>';
    return;
  }

  tbody.innerHTML = invoicesList
    .map((inv) => `
      <tr class="hover:bg-slate-50">
        <td class="px-4 py-3 font-bold ltr-num">${escapeHtml(inv.invoice_number)}</td>
        <td class="px-4 py-3">
          ${inv.type === 'out'
            ? '<span class="px-2 py-0.5 text-xs rounded-full bg-orange-100 text-orange-800">خروجی (تحویل)</span>'
            : '<span class="px-2 py-0.5 text-xs rounded-full bg-emerald-100 text-emerald-800">ورودی (دریافت)</span>'}
        </td>
        <td class="px-4 py-3 font-medium">${escapeHtml(inv.pharmacy_name)}</td>
        <td class="px-4 py-3 ltr-num">${escapeHtml(inv.invoice_date)}</td>
        <td class="px-4 py-3">${formatNum(inv.total_items)}</td>
        <td class="px-4 py-3 font-semibold">${formatNum(inv.total_amount)}</td>
        <td class="px-4 py-3 text-center">
          <button onclick="printInvoice(${inv.id})" class="px-3 py-1 text-xs rounded-lg bg-slate-800 text-white hover:bg-slate-900">
            🖨️ چاپ فاکتور
          </button>
        </td>
      </tr>
    `)
    .join('');
}

// --- چاپ لیست انقضای قفسه (مشابه عکس) ---
function printShelfReport() {
  const today = getTodayJalali();
  const time = new Date().toLocaleTimeString('fa-IR', { hour12: false });

  const rows = inventoryList
    .map(
      (item, idx) => `
      <tr>
        <td style="border:1px solid #333; padding:6px; text-align:center;">${idx + 1}</td>
        <td style="border:1px solid #333; padding:6px; text-align:center; direction:ltr;">${escapeHtml(item.item_code)}</td>
        <td style="border:1px solid #333; padding:6px;">${escapeHtml(item.name)}</td>
        <td style="border:1px solid #333; padding:6px; text-align:center;">${item.quantity}</td>
        <td style="border:1px solid #333; padding:6px; text-align:center; direction:ltr;">${escapeHtml(item.expiry_date)}</td>
        <td style="border:1px solid #333; padding:6px; width:80px;"></td>
      </tr>
    `
    )
    .join('');

  document.getElementById('print-area').innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px; border-bottom:2px solid #000; padding-bottom:10px;">
      <div>
        <h2 style="font-size:20px; font-weight:800; margin:0;">${escapeHtml(OWN_PHARMACY_NAME)}</h2>
        <p style="font-size:14px; margin:4px 0 0;">گزارش تاریخ انقضای قفسه و انبار</p>
      </div>
      <div style="font-size:12px; text-align:left;">
        <div>تاریخ چاپ: <span style="direction:ltr; display:inline-block;">${today}</span></div>
        <div>زمان چاپ: <span style="direction:ltr; display:inline-block;">${time}</span></div>
      </div>
    </div>
    <table style="width:100%; border-collapse:collapse; font-size:12px;">
      <thead>
        <tr style="background:#f3f4f6;">
          <th style="border:1px solid #333; padding:6px;">ردیف</th>
          <th style="border:1px solid #333; padding:6px;">کد کالا</th>
          <th style="border:1px solid #333; padding:6px;">مشخصات کالا</th>
          <th style="border:1px solid #333; padding:6px;">تعداد</th>
          <th style="border:1px solid #333; padding:6px;">تاریخ انقضا</th>
          <th style="border:1px solid #333; padding:6px;">یادداشت/بررسی</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
  window.print();
}

// --- چاپ فاکتور تبادل ---
async function printInvoice(id) {
  const inv = await api(`/api/invoices?id=${id}`);
  const typeLabel = inv.type === 'out' ? 'تحویل کالا به داروخانه همکار (خروجی)' : 'دریافت کالا از داروخانه همکار (ورودی)';

  const rows = inv.items
    .map(
      (item, idx) => `
      <tr>
        <td style="border:1px solid #333; padding:6px; text-align:center;">${idx + 1}</td>
        <td style="border:1px solid #333; padding:6px; text-align:center;">${item.item_code}</td>
        <td style="border:1px solid #333; padding:6px;">${escapeHtml(item.item_name)}</td>
        <td style="border:1px solid #333; padding:6px; text-align:center; direction:ltr;">${escapeHtml(item.expiry_date)}</td>
        <td style="border:1px solid #333; padding:6px; text-align:center;">${formatNum(item.quantity)}</td>
        <td style="border:1px solid #333; padding:6px; text-align:center;">${formatNum(item.unit_price)}</td>
        <td style="border:1px solid #333; padding:6px; text-align:center;">${formatNum(item.line_total)}</td>
      </tr>
    `
    )
    .join('');

  document.getElementById('print-area').innerHTML = `
    <div style="border:2px solid #000; padding:16px; border-radius:8px;">
      <div style="display:flex; justify-content:space-between; border-bottom:1px solid #333; padding-bottom:10px; margin-bottom:12px;">
        <div>
          <h2 style="font-size:18px; font-weight:800; margin:0;">${escapeHtml(OWN_PHARMACY_NAME)}</h2>
          <p style="font-size:13px; margin:4px 0 0;">فاکتور تبادل دارویی: <strong>${typeLabel}</strong></p>
        </div>
        <div style="font-size:12px; line-height:1.8;">
          <div>شماره فاکتور: <strong style="direction:ltr; display:inline-block;">${escapeHtml(inv.invoice_number)}</strong></div>
          <div>تاریخ: <strong style="direction:ltr; display:inline-block;">${escapeHtml(inv.invoice_date)}</strong></div>
        </div>
      </div>

      <div style="background:#f9fafb; border:1px solid #ccc; padding:8px 12px; margin-bottom:14px; font-size:12px; line-height:1.8;">
        <div><strong>داروخانه طرف تبادل:</strong> ${escapeHtml(inv.pharmacy_name)} ${inv.manager_name ? `(${escapeHtml(inv.manager_name)})` : ''}</div>
        <div><strong>تلفن:</strong> ${escapeHtml(inv.phone || '-')} | <strong>آدرس:</strong> ${escapeHtml(inv.address || '-')}</div>
        ${inv.notes ? `<div><strong>توضیحات:</strong> ${escapeHtml(inv.notes)}</div>` : ''}
      </div>

      <table style="width:100%; border-collapse:collapse; font-size:12px; margin-bottom:14px;">
        <thead>
          <tr style="background:#f3f4f6;">
            <th style="border:1px solid #333; padding:6px;">ردیف</th>
            <th style="border:1px solid #333; padding:6px;">کد کالا</th>
            <th style="border:1px solid #333; padding:6px;">مشخصات کالا</th>
            <th style="border:1px solid #333; padding:6px;">تاریخ انقضا</th>
            <th style="border:1px solid #333; padding:6px;">تعداد</th>
            <th style="border:1px solid #333; padding:6px;">فی (تومان)</th>
            <th style="border:1px solid #333; padding:6px;">جمع (تومان)</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
        <tfoot>
          <tr style="background:#f3f4f6; font-weight:bold;">
            <td colspan="4" style="border:1px solid #333; padding:8px;">جمع کل</td>
            <td style="border:1px solid #333; padding:8px; text-align:center;">${formatNum(inv.total_items)}</td>
            <td style="border:1px solid #333; padding:8px;"></td>
            <td style="border:1px solid #333; padding:8px; text-align:center;">${formatNum(inv.total_amount)} تومان</td>
          </tr>
        </tfoot>
      </table>

      <div style="display:flex; justify-content:space-between; padding-top:24px; font-size:12px;">
        <div>مهر و امضای تحویل‌دهنده</div>
        <div>مهر و امضای تحویل‌گیرنده</div>
      </div>
    </div>
  `;
  window.print();
}

// --- شروع برنامه ---
(async function init() {
  try {
    const auth = await api('/api/auth');
    if (auth.authenticated) {
      showApp();
      await loadAllData();
    } else {
      showLogin();
    }
  } catch {
    showLogin();
  }
})();
