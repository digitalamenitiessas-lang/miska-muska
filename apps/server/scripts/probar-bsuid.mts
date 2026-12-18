/**
 * Mensajes de WhatsApp de usuarios con nombre de usuario (BSUID, sin teléfono):
 * se reciben, y se les contesta con `recipient`. npx tsx scripts/probar-bsuid.mts
 */
import { WhatsAppAdapter, esBsuid } from '../src/channels/whatsapp/adapter.js';

const wa = new WhatsAppAdapter();
const cuerpo = (msg: object, contact: object) => ({
  object: 'whatsapp_business_account',
  entry: [{ id: 'waba', changes: [{ field: 'messages', value: {
    metadata: { phone_number_id: '123' }, contacts: [contact], messages: [msg],
  } }] }],
});

let fallas = 0;
const es = (nombre: string, real: unknown, esperado: unknown) => {
  const ok = JSON.stringify(real) === JSON.stringify(esperado);
  if (!ok) fallas++;
  console.log(ok ? '✓' : '✗', nombre, ok ? '' : `→ ${JSON.stringify(real)}`);
};

const [b] = wa.parseWebhook(cuerpo(
  { id: 'wamid.1', from_user_id: 'AR.1349120865', timestamp: '1766000000', type: 'text', text: { body: 'hola' } },
  { user_id: 'AR.1349120865', profile: { name: 'Sofi', username: 'sofi.dulce' } },
));
es('BSUID: se recibe', !!b, true);
es('BSUID: id', b?.contact.externalId, 'AR.1349120865');
es('BSUID: sin teléfono', b?.contact.phone, undefined);
es('BSUID: nombre', b?.contact.displayName, 'Sofi');
es('BSUID: usuario', b?.contact.username, 'sofi.dulce');

const [t] = wa.parseWebhook(cuerpo(
  { id: 'wamid.2', from: '5493811234567', timestamp: '1766000000', type: 'text', text: { body: 'hola' } },
  { wa_id: '5493811234567', profile: { name: 'Ana' } },
));
es('teléfono: id', t?.contact.externalId, '5493811234567');
es('teléfono: teléfono', t?.contact.phone, '+5493811234567');
es('teléfono: nombre', t?.contact.displayName, 'Ana');

es('sin nada: se descarta', wa.parseWebhook(cuerpo({ id: 'wamid.3', timestamp: '1', type: 'text', text: { body: 'x' } }, {})).length, 0);
es('esBsuid AR.', esBsuid('AR.1349120865'), true);
es('esBsuid teléfono', esBsuid('5493811234567'), false);

console.log(fallas ? `\n${fallas} fallas` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
