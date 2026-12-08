const byId = (id) => document.getElementById(id);
const view = byId('view');
const dialog = byId('dialog');
const navigation = [['overview', 'Overview', 'home'], ['bookings', 'Orders', 'calendar'], ['catalog', 'Catalog', 'catalog']];
const icons = {
  home: '<path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 21v-7h6v7"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  catalog: '<path d="M4 19V5a2 2 0 0 1 2-2h14v17H6a2 2 0 1 1 0-4h14M8 7h8m-8 4h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  money: '<path d="M6 4h12M6 8h12M7 4h3a4 4 0 0 1 0 8H7l9 8"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="m4 6 13-3v3m4 5h-6v4h6m-4-2h.01"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
};
const icon = (name) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
document.querySelectorAll('[data-icon]').forEach(element => { element.innerHTML = icon(element.dataset.icon); });

const escape = (value) => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

const timezone = 'Asia/Kolkata';
const timeNow = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts();
  const { year, month, day, hour, minute } = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return { date: [year, month, day].join('-'), time: hour + ':' + minute };
};
const dateOf = date => new Date(date + 'T12:00:00Z');
const formatDate = (date, options) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...options }).format(dateOf(date));
const longDate = date => formatDate(date, { day: 'numeric', month: 'long', year: 'numeric' });
const formatTime = time => {
  const [hour, minute] = time.split(':').map(Number);
  return (hour % 12 || 12) + ':' + String(minute).padStart(2, '0') + (hour < 12 ? ' AM' : ' PM');
};
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const rupees = paise => currency.format(paise / 100);
const cents = value => Math.round(Number(value) * 100);
const state = {
  data: null,
  page: pageFromHash(),
  period: 'month',
  month: timeNow().date.slice(0, 7),
  fromDate: '',
  toDate: '',
  query: '',
  status: 'All statuses',
};
let toastTimer;
let focusBeforeDialog;

function pageFromHash() {
  return navigation.find(([key]) => '#' + key === location.hash)?.[0] ?? 'overview';
}
const paymentsFor = (id) => state.data.payments.filter(payment => payment.booking_id === id);
const paid = (id) => paymentsFor(id).reduce((total, payment) => total + payment.amount, 0);
const balance = booking => booking.price - paid(booking.id);
const getBooking = id => state.data.bookings.find(booking => booking.id === id);
const getService = id => state.data.services.find(service => service.id === id);
const sum = (items, number) => items.reduce((total, item) => total + number(item), 0);

async function request(path = '/api/studio', body) {
  const options = body === undefined ? {} : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  };
  const response = await fetch(path, options).catch(() => {
    throw new Error('Connection interrupted. Please try again.');
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.error ?? 'Unable to connect. Please try again.');
    error.conflict = data?.conflict;
    throw error;
  }
  if (!data) throw new Error('The response was interrupted. Please try again.');
  return data;
}

function empty(title, message, action = '') {
  return '<div class="empty"><span class="empty-icon">' + icon('calendar') + '</span><strong>' + title +
    '</strong><p>' + message + '</p>' + action + '</div>';
}
function bookingRow(booking, showBalance = false) {
  const secondary = booking.status === 'Confirmed' ? formatTime(booking.time) : booking.status;
  return `<button class="booking-row" data-action="booking" data-id="${escape(booking.id)}">
    <span class="booking-date"><b>${Number(booking.date.slice(8))}</b><span>${formatDate(booking.date, { month: 'short' })}</span></span>
    <span class="row-main"><strong>${escape(booking.name)}</strong><small>${escape(booking.service_name)}</small></span>
    <span class="row-tail"><strong>${showBalance ? rupees(balance(booking)) + ' due' : rupees(booking.price)}</strong><small>${secondary}</small></span>
  </button>`;
}
function metric(label, value, symbol, style = '') {
  return `<div class="metric"><i class="${style}">${icon(symbol)}</i><span>${label}</span><strong>${value}</strong></div>`;
}
function overview() {
  const now = timeNow();
  const inPeriod = date => state.period === 'all' || date.startsWith(now.date.slice(0, 7));
  const { bookings, payments } = state.data;
  const periodOrders = bookings.filter(booking => inPeriod(booking.date));
  const active = bookings.filter(booking => booking.status === 'Confirmed');
  const today = active.filter(booking => booking.date === now.date);
  const upcoming = active.filter(booking => booking.date + booking.time >= now.date + now.time);
  const outstanding = bookings.filter(booking => booking.status !== 'Cancelled' && balance(booking) > 0);
  const due = periodOrders.filter(booking => booking.status !== 'Cancelled');
  return `<section class="hero"><div class="hero-content">
    <div class="hero-date">${formatDate(now.date, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
    <h1>${escape(state.data.profile?.greeting ?? 'Order overview')}</h1><p>${today.length === 0 ? 'Your calendar is clear today.' :
      'You have ' + today.length + (today.length === 1 ? ' order' : ' orders') + ' today.'}</p></div></section>
    <section class="overview" aria-labelledby="summary-heading">
      <div class="section-head"><h2 id="summary-heading">Order summary</h2>
        <select class="compact" id="period" aria-label="Summary period"><option value="month" ${state.period === 'month' ? 'selected' : ''}>This month</option><option value="all" ${state.period === 'all' ? 'selected' : ''}>All time</option></select>
      </div>
      <div class="metrics">
        ${metric('Total orders', periodOrders.length, 'catalog')}
        ${metric('Upcoming', upcoming.filter(booking => inPeriod(booking.date)).length, 'calendar')}
        ${metric('Completed', periodOrders.filter(booking => booking.status === 'Completed').length, 'check', 'green')}
        ${metric('Money received', rupees(sum(payments.filter(payment => inPeriod(payment.date)), payment => payment.amount)), 'money', 'green')}
        ${metric('Balance due', rupees(sum(due, balance)), 'wallet')}
      </div>
    </section>
    <section class="workspace">
      <div class="panel"><div class="panel-head"><h2>Upcoming orders</h2><a class="plain" href="#bookings">All bookings</a></div>
        ${upcoming.length ? upcoming.slice(0, 5).map(booking => bookingRow(booking)).join('') :
          empty('No upcoming orders', 'New orders will appear here.', '<button class="secondary" data-action="new-booking">Add an order</button>')}
      </div>
      <div class="panel"><div class="panel-head"><h2>Balances to collect</h2></div>
        ${outstanding.length ? outstanding.slice(0, 6).map(booking => bookingRow(booking, true)).join('') :
          empty('No outstanding balances', 'Orders with a remaining balance will appear here.')}
      </div>
    </section>`;
}
function calendar() {
  const first = dateOf(state.month + '-01');
  const mondayOffset = (first.getUTCDay() + 6) % 7;
  first.setUTCDate(1 - mondayOffset);
  const today = timeNow().date;
  const selectedDay = selectedOrderDay();
  const counts = new Map();
  state.data.bookings.forEach(booking => {
    if (booking.status !== 'Cancelled') counts.set(booking.date, (counts.get(booking.date) ?? 0) + 1);
  });
  const days = Array.from({ length: 42 }, (_, index) => {
    const day = new Date(first);
    day.setUTCDate(first.getUTCDate() + index);
    const date = day.toISOString().slice(0, 10);
    const count = counts.get(date) ?? 0;
    const classes = [date === today && 'today', !date.startsWith(state.month) && 'outside', count && 'has-bookings'].filter(Boolean).join(' ');
    return `<button class="day ${classes}" data-action="day" data-id="${date}" aria-pressed="${selectedDay === date}" aria-label="${longDate(date)}, ${count} ${count === 1 ? 'order' : 'orders'}">${day.getUTCDate()}</button>`;
  }).join('');
  return `<section class="panel" aria-label="Order calendar">
    <div class="calendar-head"><button class="icon-button" data-action="previous-month" aria-label="Previous month">${icon('left')}</button>
      <strong>${formatDate(state.month + '-01', { month: 'long', year: 'numeric' })}</strong>
      <button class="icon-button" data-action="next-month" aria-label="Next month">${icon('right')}</button>
    </div><div class="calendar">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day => '<span class="weekday">' + day + '</span>').join('')}${days}</div>
  </section>`;
}
function selectedOrderDay() {
  return state.fromDate === state.toDate ? state.fromDate : '';
}

function bookingResults() {
  const { fromDate, toDate } = state;
  if (fromDate && toDate && fromDate > toDate) {
    return '<p class="notice error" role="alert">Choose a To date on or after the From date.</p>';
  }
  const query = state.query.trim().toLowerCase();
  const bookings = state.data.bookings.filter(booking =>
    (!fromDate || booking.date >= fromDate) &&
    (!toDate || booking.date <= toDate) &&
    (state.status === 'All statuses' || booking.status === state.status) &&
    (!query || [booking.name, booking.phone, booking.service_name].some(value => value.toLowerCase().includes(query))));
  const count = `<p class="order-count muted" role="status">${bookings.length} ${bookings.length === 1 ? 'order' : 'orders'} found</p>`;
  if (!bookings.length) return count + empty('No matching orders', 'Try adjusting your filters.');
  return count + bookings.map(booking => bookingRow(booking)).join('');
}

function orderDateFilter(label, id, value) {
  return `<label class="date-filter" for="${id}">
    <span id="${id}-label">${label}</span>
    <span class="date-filter-display" aria-hidden="true">
      <span class="${value ? '' : 'muted'}">${value ? longDate(value) : 'Select date'}</span>
      ${icon('calendar')}
    </span>
    <input type="date" id="${id}" aria-labelledby="${id}-label" min="2000-01-01" max="2099-12-31" value="${value}">
  </label>`;
}

function bookingPage() {
  const selectedDay = selectedOrderDay();
  return `<div class="page-head"><div><h1>Orders</h1><p>Find orders by customer, date, or status.</p></div></div>
  <div class="workspace">
    <section class="panel"><div class="panel-head"><h2>${selectedDay ? longDate(selectedDay) : 'Order list'}</h2>
    ${state.fromDate || state.toDate ? '<button class="plain" data-action="clear-dates">Clear dates</button>' : ''}</div>
    <div class="filters">
      <input type="search" id="search" value="${escape(state.query)}" aria-label="Search orders" placeholder="Search name, phone, or item">
      <select id="status-filter" aria-label="Order status">${['All statuses','Confirmed','Completed','Cancelled'].map(status =>
        `<option ${status === state.status ? 'selected' : ''}>${status}</option>`).join('')}</select>
    </div>
    <div class="date-filters">
      ${orderDateFilter('From', 'from-date', state.fromDate)}
      ${orderDateFilter('To', 'to-date', state.toDate)}
    </div><div id="booking-results">${bookingResults()}</div></section>
    ${calendar()}
  </div>`;
}
function catalogPage() {
  const services = state.data.services;
  const notes = state.data.profile?.catalogNotes ?? [];
  const categories = [...new Set(services.map(service => service.category))];
  return `<div class="page-head"><div><h1>Catalog</h1><p>Manage the items and prices available for orders.</p></div>
    <button class="secondary" data-action="new-service">${icon('plus')} Add item</button></div>
    ${categories.map(category => `<section class="overview"><h2>${escape(category)}</h2><div class="service-grid">
    ${services.filter(service => service.category === category).map(service => `<article class="panel service">
      <h3>${escape(service.name)}</h3><span class="service-price">${rupees(service.price)}</span>
      ${service.active ? '' : '<span class="chip cancelled">Inactive</span>'}
      ${service.details ? '<p>' + escape(service.details) + '</p>' : ''}
      <button class="secondary" data-action="edit-service" data-id="${escape(service.id)}">Edit item</button></article>`).join('')}
    </div></section>`).join('')}
    ${services.length ? '' : '<section class="panel">' + empty('No catalog items', 'Add an item to start taking orders.') + '</section>'}
    ${notes.length ? `<section class="panel catalog-notes">
      <div class="panel-head"><h2>Catalog notes</h2></div>
      ${notes.map(note => '<p>' + escape(note) + '</p>').join('')}
    </section>` : ''}`;
}
function render() {
  const brand = state.data?.profile?.brand ?? 'Order Manager';
  const owner = state.data?.profile?.owner ?? 'Owner';
  document.title = brand;
  byId('brand-name').textContent = brand;
  byId('brand-link').setAttribute('aria-label', brand + ' overview');
  byId('owner-avatar').textContent = owner[0].toUpperCase();
  byId('owner-name').textContent = owner;
  byId('breadcrumb').textContent = { overview: 'Overview', bookings: 'Orders', catalog: 'Catalog' }[state.page];
  byId('navigation').innerHTML = navigation.map(([key, label, symbol]) =>
    `<a href="#${key}" ${state.page === key ? 'aria-current="page"' : ''}>${icon(symbol)}<span>${label}</span></a>`).join('');
  byId('new-order').hidden = !state.data;
  if (!state.data) return;
  view.innerHTML = { overview, bookings: bookingPage, catalog: catalogPage }[state.page]();
}
async function load() {
  state.data = await request();
  render();
}
function notify(message) {
  const toast = byId('toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3500);
}

function openDialog(title, content) {
  pendingConflict = undefined;
  if (!dialog.open) focusBeforeDialog = document.activeElement;
  dialog.setAttribute('aria-labelledby', 'modal-title');
  dialog.innerHTML = `<div class="modal-head"><h2 id="modal-title">${escape(title)}</h2>
    <button class="icon-button" data-action="close" aria-label="Close">${icon('close')}</button></div>${content}`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  dialog.querySelector('[autofocus], .modal-head button')?.focus();
}
dialog.addEventListener('close', () => {
  if (focusBeforeDialog?.isConnected) focusBeforeDialog.focus();
  else document.querySelector('.topbar button').focus();
});
const input = (label, name, value = '', attributes = '') =>
  `<label>${label}<input name="${name}" value="${escape(value)}" ${attributes}></label>`;
function choices(items, selected) {
  return items.map(item => `<option value="${escape(item)}" ${item === selected ? 'selected' : ''}>${escape(item)}</option>`).join('');
}
function formEnd(label, extra = '') {
  return `<div id="form-notice" class="notice" role="alert" hidden></div><div class="modal-actions">
    <button type="button" class="secondary" ${extra || 'data-action="close"'}>Cancel</button>
    <button class="primary" type="submit">${label}</button></div>`;
}
function bookingForm(booking) {
  const services = state.data.services.filter(service => service.active || service.id === booking?.service_id);
  const serviceOptions = services.map(service =>
    `<option value="${escape(service.id)}" ${service.id === booking?.service_id ? 'selected' : ''}>${escape(service.name)} · ${rupees(service.price)}</option>`).join('');
  openDialog(booking ? 'Edit order' : 'New order', `<form class="modal-body" data-form="booking" data-id="${booking?.id ?? ''}">
  <div class="fields">
    ${input('Customer name', 'name', booking?.name, 'required maxlength="100" autocomplete="off" autofocus')}
    ${input('Phone number', 'phone', booking?.phone, 'type="tel" maxlength="30" autocomplete="off"')}
    ${input('Order date', 'date', booking?.date ?? (selectedOrderDay() || timeNow().date), 'type="date" required min="2000-01-01" max="2099-12-31"')}
    ${input('Start time', 'time', booking?.time, 'type="time" required')}
    <label class="full">Item<select name="service_id" required><option value="">Choose an item</option>${serviceOptions}</select></label>
    ${input('Agreed amount (₹)', 'price', booking ? booking.price / 100 : '', 'type="number" required min="0.01" max="1000000" step="0.01"')}
    ${input('Quantity', 'people', booking?.people ?? 1, 'type="number" required min="1" max="99"')}
    ${input('Location', 'venue', booking?.venue, 'maxlength="180"')}
    <label>Order status<select name="status">${choices(['Confirmed','Completed','Cancelled'], booking?.status ?? 'Confirmed')}</select></label>
    <label class="full">Notes<textarea name="notes" maxlength="2000">${escape(booking?.notes)}</textarea></label>
  </div>${formEnd('Save order', booking ? 'data-action="booking" data-id="' + escape(booking.id) + '"' : '')}</form>`);
}
function bookingDetails(booking) {
  const due = balance(booking);
  const payments = paymentsFor(booking.id);
  const detail = (label, value, className = '') => `<div class="${className}"><dt>${label}</dt><dd>${escape(value)}</dd></div>`;
  const paymentRows = ['Deposit', 'Final payment'].map(kind => {
    const payment = payments.find(item => item.kind === kind);
    return `<div class="payment-item"><div><strong>${kind}</strong><small>
      ${payment ? rupees(payment.amount) + ' · ' + escape(payment.method) + ' · ' + longDate(payment.date) +
        (payment.reference ? ' · ' + escape(payment.reference) : '') : 'Awaiting payment'}</small></div>
      ${payment || due > 0 ? `<button class="secondary" data-action="payment" data-id="${escape(booking.id)}" data-kind="${kind}">${payment ? 'Edit' : 'Record'}</button>` : ''}
    </div>`;
  }).join('');
  openDialog(booking.name, `<div class="modal-body">
    <div class="label-row"><span class="chip ${booking.status.toLowerCase()}">${booking.status}</span>
    <span class="muted">${escape(booking.service_name)}</span></div>
    <dl class="details">
      ${detail('Scheduled for', longDate(booking.date) + ' · ' + formatTime(booking.time))}
      ${detail('Phone', booking.phone || '—')}${detail('Location', booking.venue || '—')}${detail('Quantity', booking.people)}
      ${booking.notes ? detail('Notes', booking.notes, 'full') : ''}
    </dl>
    <div class="totals"><div><small>Agreed total</small><strong>${rupees(booking.price)}</strong></div>
      <div><small>Received</small><strong>${rupees(paid(booking.id))}</strong></div>
      <div><small>Balance due</small><strong>${rupees(due)}</strong></div>
    </div>${paymentRows}
    <div class="modal-actions"><button class="secondary" data-action="edit-booking" data-id="${escape(booking.id)}">Edit order</button></div>
  </div>`);
}
function paymentForm(booking, kind) {
  const current = paymentsFor(booking.id).find(item => item.kind === kind);
  const maximum = (balance(booking) + (current?.amount ?? 0)) / 100;
  openDialog(kind, `<form class="modal-body" data-form="payment" data-id="${escape(booking.id)}" data-kind="${kind}">
    <p class="muted">${escape(booking.name)} · ${rupees(balance(booking))} currently due</p>
    <div class="fields">
      ${input('Amount (₹)', 'amount', current ? current.amount / 100 : (kind === 'Final payment' ? maximum : ''), 'autofocus type="number" required min="0.01" max="' + maximum + '" step="0.01"')}
      ${input('Date received', 'date', current?.date ?? timeNow().date, 'type="date" required min="2000-01-01" max="2099-12-31"')}
      <label>Payment method<select name="method">${choices(['Online','Cash'], current?.method ?? 'Online')}</select></label>
      ${input('Reference (optional)', 'reference', current?.reference, 'maxlength="100" placeholder="e.g. UPI reference"')}
    </div>${formEnd('Save payment', 'data-action="booking" data-id="' + escape(booking.id) + '"')}</form>`);
}
function serviceForm(service) {
  openDialog(service ? 'Edit item' : 'Add item', `<form class="modal-body" data-form="service" data-id="${service?.id ?? ''}">
    <div class="fields">
      ${input('Item name', 'name', service?.name, 'autofocus required maxlength="120"')}
      ${input('Category', 'category', service?.category, 'required maxlength="60" list="categories"')}
      <datalist id="categories">${[...new Set(state.data.services.map(item => item.category))].map(category => '<option value="' + escape(category) + '"></option>').join('')}</datalist>
      ${input('Price (₹)', 'price', service ? service.price / 100 : '', 'type="number" required min="0.01" max="1000000" step="0.01"')}
      <label class="full">Description<textarea name="details" maxlength="2000">${escape(service?.details)}</textarea></label>
      <label class="check full"><input type="checkbox" name="active" ${!service || service.active ? 'checked' : ''}> Show when adding orders</label>
    </div>${formEnd('Save item')}</form>`);
}
let saving = false;
let pendingConflict;
function changeMonth(offset) {
  const next = dateOf(state.month + '-01');
  next.setUTCMonth(next.getUTCMonth() + offset);
  state.month = next.toISOString().slice(0, 7);
  render();
  view.querySelector('[data-action="' + (offset < 0 ? 'previous-month' : 'next-month') + '"]').focus();
}
document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const { action, id, kind } = button.dataset;
  if (saving) return;
  if (action === 'retry') return start();
  if (!state.data) return;
  switch (action) {
    case 'new-booking':
      if (state.data.services.some(service => service.active)) return bookingForm();
      notify('Add a catalog item first.');
      return serviceForm();
    case 'edit-booking': return bookingForm(getBooking(id));
    case 'booking': return bookingDetails(getBooking(id));
    case 'payment': return paymentForm(getBooking(id), kind);
    case 'new-service': return serviceForm();
    case 'edit-service': return serviceForm(getService(id));
    case 'close': return dialog.close();
    case 'save-conflict':
      if (pendingConflict?.form.isConnected) return submitForm(pendingConflict.form, true);
      return;
    case 'previous-month': return changeMonth(-1);
    case 'next-month': return changeMonth(1);
    case 'day':
      state.fromDate = state.toDate = selectedOrderDay() === id ? '' : id;
      state.month = id.slice(0, 7);
      render();
      view.querySelector('[data-action="day"][data-id="' + id + '"]')?.focus();
      return;
    case 'clear-dates':
      state.fromDate = state.toDate = '';
      render();
      byId('from-date').focus();
  }
});
dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
window.addEventListener('hashchange', () => {
  state.page = pageFromHash();
  render();
  window.scrollTo(0, 0);
});
view.addEventListener('input', event => {
  if (event.target.id === 'search') {
    state.query = event.target.value;
    byId('booking-results').innerHTML = bookingResults();
  }
});
document.addEventListener('change', event => {
  const target = event.target;
  if (target.id === 'period') {
    state.period = target.value;
    render();
    byId('period').focus();
  }
  if (target.id === 'status-filter') {
    state.status = target.value;
    byId('booking-results').innerHTML = bookingResults();
  }
  if (target.id === 'from-date' || target.id === 'to-date') {
    if (!target.reportValidity()) return;
    state[target.id === 'from-date' ? 'fromDate' : 'toDate'] = target.value;
    if (target.value) state.month = target.value.slice(0, 7);
    render();
    byId(target.id).focus();
  }
  if (target.name === 'service_id') {
    const selectedService = getService(target.value);
    target.form.elements.price.value = selectedService ? selectedService.price / 100 : '';
  }
});
dialog.addEventListener('input', () => {
  if (pendingConflict) {
    pendingConflict = undefined;
    byId('form-notice').hidden = true;
  }
});

async function submitForm(form, allowConflict = false) {
  if (saving || !form.reportValidity()) return;
  const { form: type, id, kind } = form.dataset;
  const body = Object.fromEntries(new FormData(form));
  let path;
  if (type === 'booking') {
    path = '/api/bookings' + (id ? '/' + id : '');
    body.price = cents(body.price);
    body.people = Number(body.people);
    body.allowConflict = allowConflict;
  } else if (type === 'payment') {
    path = '/api/bookings/' + id + '/payment';
    body.kind = kind;
    body.amount = cents(body.amount);
  } else {
    path = '/api/services' + (id ? '/' + id : '');
    body.price = cents(body.price);
    body.active = form.elements.active.checked;
    if (!id) body.id = form.dataset.createId ??= crypto.randomUUID();
  }
  const notice = byId('form-notice');
  pendingConflict = undefined;
  notice.hidden = true;
  saving = true;
  form.querySelectorAll('button').forEach(button => { button.disabled = true; });
  let result;
  try {
    result = await request(path, body);
    if (type === 'service' && !result.service) {
      throw new Error('Could not confirm the item was saved. Please try again.');
    }
  } catch (error) {
    result = undefined;
    notice.hidden = false;
    notice.classList.toggle('error', !error.conflict);
    notice.textContent = error.message;
    if (error.conflict) {
      pendingConflict = { form };
      notice.innerHTML = `<div><strong>Another order is scheduled at this time.</strong> ${escape(error.conflict.name)} has ${escape(error.conflict.service_name)} at ${formatTime(body.time)}.</div>
        <button type="button" class="secondary" data-action="save-conflict">Keep both orders</button>`;
      notice.querySelector('button').focus();
    }
    notice.scrollIntoView({ block: 'nearest' });
  } finally {
    form.querySelectorAll('button').forEach(button => { button.disabled = false; });
    saving = false;
  }
  if (!result) return;

  if (type === 'service') {
    const service = result.service;
    state.data.services = state.data.services.filter(item => item.id !== service.id);
    state.data.services.push(service);
    state.data.services.sort((first, second) =>
      first.category.localeCompare(second.category) || first.name.localeCompare(second.name));
    render();
    dialog.close();
    notify('Item saved');
    return;
  }

  saving = true;
  form.querySelectorAll('button').forEach(button => { button.disabled = true; });
  try {
    await load();
    bookingDetails(getBooking(result.id ?? id));
    notify({ booking: 'Order saved', payment: 'Payment saved' }[type]);
  } catch {
    dialog.close();
    notify('Saved. Refresh to see the updated record.');
  } finally {
    saving = false;
  }
}
dialog.addEventListener('submit', event => {
  event.preventDefault();
  submitForm(event.target);
});

function showLoadError(error) {
  view.innerHTML = '<div class="panel">' + empty('Could not load orders', escape(error.message),
    '<button class="secondary" data-action="retry">Try again</button>') + '</div>';
}

async function start() {
  render();
  try { await load(); }
  catch (error) { showLoadError(error); }
}

start();
