const { default: makeWASocket, useMultiFileAuthState } = require('@whiskeysockets/baileys');
const pino = require('pino');
let tickets = {};
let contador = 1;

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState('auth');
  const sock = makeWASocket({ logger: pino({level:'silent'}), auth: state, printQRInTerminal: false });
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (u) => {
    if(u.connection === 'open') console.log('CONECTADO!');
    if(u.connection === 'close') {
      console.log('Se cerro, reintentando en 5 seg...');
      setTimeout(start, 5000);
    }
  });

  if (!state.creds.registered) {
    const numeroBot = process.env.BOT_NUMBER;
    console.log('Intentando con numero: ' + numeroBot);
    const pedirCodigo = async () => {
      try {
        const code = await sock.requestPairingCode(numeroBot);
        console.log('TU CODIGO DE VINCULACION ES: ' + code);
      } catch(e) {
        console.log('Fallo, reintentando en 10 seg... ' + e.message);
        setTimeout(pedirCodigo, 10000);
      }
    };
    setTimeout(pedirCodigo, 8000);
  }

  sock.ev.on('messages.upsert', async ({messages}) => {
    try {
      const m = messages[0];
      if(!m.message || m.key.fromMe) return;
      const texto = m.message.conversation || m.message.extendedTextMessage?.text || '';
      const jidLid = m.key.remoteJid;
      const jidPn = m.key.remoteJidAlt || m.key.remoteJid;
      const numeroReal = jidPn.split('@')[0];
      const esAdmin = jidLid.includes('59163604338') || jidPn.includes('59163604338');
      const adminPn = '59163604338@s.whatsapp.net';
      const esGrupo = jidLid.endsWith('@g.us');

      if(texto.startsWith('!ticket') && !esAdmin && !esGrupo) {
        const nombre = m.pushName || 'Usuario';
        const motivoTexto = texto.replace('!ticket','').trim().toLowerCase();
        let motivo = 'Quiere hacer un pedido, si estas disponible escribeme.';
        if(motivoTexto.includes('delivery')) motivo = 'Quiere hacer un pedido de DELIVERY, si estas disponible escribeme.';
        if(motivoTexto && !motivoTexto.includes('delivery')) motivo = motivoTexto;
        const idTicket = contador++;
        try {
          const grupo = await sock.groupCreate(`Ticket #${idTicket} - ${nombre}`, [jidPn]);
          tickets[idTicket] = { jid: jidLid, jidPn: jidPn, nombre: nombre, numero: numeroReal, grupoId: grupo.id };
          await sock.sendMessage(grupo.id, { text: `Hola ${nombre}, tu ticket #${idTicket} fue creado.\n\nVe pensando en tu pedido mientras llega el que te atendera.` });
          await sock.sendMessage(adminPn, { text: `🚨 NUEVO TICKET #${idTicket}\nCliente: ${nombre}\nNumero: ${numeroReal}\nMotivo: ${motivo}\n\nPara entrar al grupo y atenderlo, solo escribe:\n!responder ${idTicket}` });
          await sock.sendMessage(jidLid, { text: `Listo ${nombre}, tu ticket #${idTicket} fue creado. Revisa tus grupos, ve pensando en tu pedido mientras llega el que te atendera.` });
        } catch(e) {
          tickets[idTicket] = { jid: jidLid, jidPn: jidPn, nombre: nombre, numero: numeroReal, grupoId: null };
          await sock.sendMessage(adminPn, { text: `🚨 NUEVO TICKET #${idTicket}\nCliente: ${nombre}\nNumero: ${numeroReal}\nMotivo: ${motivo}\n\nPara atenderlo, escribe:\n!responder ${idTicket}` });
          await sock.sendMessage(jidLid, { text: `Listo ${nombre}, tu ticket #${idTicket} fue creado. Ve pensando en tu pedido mientras llega el que te atendera.` });
        }
      }

      if(texto.startsWith('!responder') && esAdmin && !esGrupo) {
        const partes = texto.trim().split(' ');
        const id = partes[1];
        const ticket = tickets[id];
        if(!ticket) {
          await sock.sendMessage(jidLid, { text: `No encontre el ticket #${id}.` });
          return;
        }
        if(!ticket.grupoId) {
          await sock.sendMessage(jidLid, { text: `El ticket #${id} no tiene grupo.` });
          return;
        }
        try {
          await sock.groupParticipantsUpdate(ticket.grupoId, [adminPn], 'add');
          await sock.sendMessage(ticket.grupoId, { text: `@${ticket.numero} ya llego tu delivery, dile cual es tu pedido.`, mentions: [ticket.jid] });
          await sock.sendMessage(jidLid, { text: `Listo, ya te meti al grupo Ticket #${id} - ${ticket.nombre}. Entra a atenderlo.` });
        } catch(e) {
          await sock.sendMessage(jidLid, { text: `No pude meterte automatico. Entra con el link:` });
          const invite = await sock.groupInviteCode(ticket.grupoId);
          await sock.sendMessage(jidLid, { text: 'https://chat.whatsapp.com/' + invite });
        }
      }

      if(texto.trim() === '!cerrar' && esGrupo && esAdmin) {
        let idTicket = null;
        for(let id in tickets) { if(tickets[id].grupoId === jidLid) idTicket = id; }
        await sock.sendMessage(jidLid, { text: `✅ Ticket #${idTicket || ''} cerrado. Gracias por tu pedido! El grupo se cerrara en 5 segundos.` });
        setTimeout(async () => {
          try {
            const meta = await sock.groupMetadata(jidLid);
            const participantes = meta.participants.map(p => p.id);
            for(let p of participantes) {
              if(p !== adminPn && !p.includes('75144764')) {
                try { await sock.groupParticipantsUpdate(jidLid, [p], 'remove'); } catch(e) {}
              }
            }
            await sock.sendMessage(jidLid, { text: 'Ticket cerrado.' });
          } catch(e) {}
        }, 5000);
      }
    } catch(e) {
      console.log('Error en mensaje: ' + e.message);
    }
  });
}
start();
setInterval(()=>{}, 10000);
