/* MASTRATEC · leitura da foto da ficha por IA (opcional).
   Repassa as imagens para a API da Anthropic com a chave guardada no Netlify (ANTHROPIC_API_KEY)
   e devolve a resposta em streaming, para não estourar o tempo limite das funções. */
const json = (obj, status) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

export default async (request) => {
  if (request.method !== 'POST') return json({ erro: 'Método não permitido' }, 405);
  const codigo = Netlify.env.get('CODIGO_ACESSO');
  if (!codigo || request.headers.get('x-codigo') !== codigo) return json({ erro: 'CODIGO_INVALIDO' }, 401);
  const chave = Netlify.env.get('ANTHROPIC_API_KEY');
  if (!chave) return json({ erro: 'IA_DESATIVADA' }, 400);
  let b;
  try { b = await request.json(); } catch { return json({ erro: 'Pedido inválido' }, 400); }
  const imagens = Array.isArray(b.imagens) ? b.imagens.slice(0, 4) : [];
  if (!imagens.length) return json({ erro: 'Nenhuma imagem enviada' }, 400);
  const content = imagens.map(im => ({ type: 'image', source: { type: 'base64', media_type: /^image\/(jpeg|png|webp|gif)$/.test(im.tipo) ? im.tipo : 'image/jpeg', data: String(im.base64 || '') } }));
  content.push({ type: 'text', text: String(b.prompt || '').slice(0, 20000) });
  const up = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': chave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: Netlify.env.get('MODELO_IA') || 'claude-sonnet-5-5', max_tokens: 8000, stream: true, messages: [{ role: 'user', content }] })
  });
  if (!up.ok) { const t = await up.text(); return json({ erro: 'A IA respondeu ' + up.status + ': ' + t.slice(0, 300) }, 502); }
  return new Response(up.body, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' } });
};

export const config = { path: '/api/ia' };
