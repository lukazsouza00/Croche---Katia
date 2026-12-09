import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, NOME_LOJA } from './config.js';

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

document.querySelectorAll('[data-nome-loja]').forEach(el => (el.textContent = NOME_LOJA));

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const brl = v => moeda.format(Number(v) || 0);

/** Data de hoje no formato AAAA-MM-DD, no fuso do aparelho */
export const hojeISO = () => new Date().toLocaleDateString('sv-SE');

/** '2026-12-15' → '15/12/2026' */
export const dataBR = iso => {
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
};

export const esc = s =>
  String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Aceita "45", "45,90", "45.90", "R$ 1.234,56" */
export function lerPreco(txt) {
  const t = String(txt ?? '').replace(/\s|R\$/g, '');
  if (!t) return null;
  const n = Number(t.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

export function linkWhats(telefone, mensagem) {
  let num = String(telefone || '').replace(/\D/g, '');
  if (num.length <= 11) num = '55' + num;
  return `https://wa.me/${num}?text=${encodeURIComponent(mensagem)}`;
}

/** Diminui a foto antes de enviar (economiza o espaço grátis do Supabase) */
export async function reduzirFoto(arquivo, ladoMax = 1200, qualidade = 0.8) {
  const bmp = await createImageBitmap(arquivo, { imageOrientation: 'from-image' });
  const escala = Math.min(1, ladoMax / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * escala);
  canvas.height = Math.round(bmp.height * escala);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise(ok => canvas.toBlob(ok, 'image/jpeg', qualidade));
}

let timerAviso;
export function aviso(msg, erro = false) {
  const el = document.getElementById('aviso');
  if (!el) return alert(msg);
  el.textContent = msg;
  el.className = 'on' + (erro ? ' erro' : '');
  clearTimeout(timerAviso);
  timerAviso = setTimeout(() => (el.className = ''), erro ? 5000 : 2500);
}
