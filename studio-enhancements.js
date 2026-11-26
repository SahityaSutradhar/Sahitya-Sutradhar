Sahitya-Sutradhar integrated website feature pack. Requires app.js + the additive SQL migration. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const client = () => window.supabaseClient || null;
  const bridge = () => window.SutradharBridge || null;
  const esc = (value = '') => String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const fmt = (value) => Number(value || 0).toLocaleString('hi-IN');
  const dateFmt = (value) => value ? new Date(value).toLocaleString('hi-IN', {dateStyle:'medium', timeStyle:'short'}) : '—';
  const notify = (message) => { if (bridge()?.toast) bridge().toast(message); else window.alert(message); };
  const empty = (message) => `<div class="studio-empty">${esc(message)}</div>`;
