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

  sock.ev.on('group-participants.update', async (u) => {
    try {
      const esAdminEntrando = u.participants.some(p => p.includes('59163604338')) || u.participantsAlt?.some(p => p.includes('59163604338'));
      if(u.action === 'add' && esAdminEntrando) {
        const grupoId = u.id;
        let t = null;
        for(let id in tickets) { if(tickets[id].grupoId === grupoId) t = tickets[id]; }
        if(!t) return;
        await sock.groupRevokeInvite(grupoId);
        await sock.sendMessage(grupoId, { text: `@${t.numero} ya llego tu delivery, dile cual es tu pedido.`, mentions: [t.jid] });
      }
    } catch(e) { console.log('Error al revocar: ' + e.message); }
  });

  sock.ev.on('messages.upsert', async ({messages}) => {
    try {
      const m = messages[0];
      if(!m.message || m.key.fromMe) return;
      const texto = m.message.conversation || m.message.extendedTextMessage?.text || '';
      const jidReal = m.key.remoteJid;
      const jidAlt = m.key.remoteJidAlt || '';
      const numeroReal = (jidAlt || jidReal).split('@')[0];
      const esAdmin = jidReal.includes('59163604338') || jidAlt.includes('59163604338');
      const admin = '59163604338@s.whatsapp.net';

      if(texto.startsWith('!ticket') && !esAdmin) {
        const nombre = m.pushName || 'Usuario';
        const motivoTexto = texto.replace('!ticket','').trim().toLowerCase();
        let motivo = 'Quiere hacer un pedido, si estas disponible escribeme.';
        if(motivoTexto.includes('delivery')) motivo = 'Quiere hacer un pedido de DELIVERY, si estas disponible escribeme.';
        if(motivoTexto && !motivoTexto.includes('delivery')) motivo = motivoTexto;
        const idTicket = contador++;
        tickets[idTicket] = { jid: jidReal, nombre: nombre, numero: numeroReal, grupoId: null };
        await sock.sendMessage(admin, { text: `🚨 NUEVO TICKET #${idTicket}\nCliente: ${nombre}\nNumero: ${numeroReal}\nMotivo: ${motivo}\n\nPara crear el grupo y atenderlo, solo escribe:\n!responder ${idTicket}` });
        await sock.sendMessage(jidReal, { text: `Listo ${nombre}, tu ticket #${idTicket} fue creado. Ve pensando en tu pedido mientras llega el que te atendera.` });
      }

      if(texto.startsWith('!responder') && esAdmin) {
        const partes = texto.trim().split(' ');
        const id = partes[1];
        const ticket = tickets[id];
        if(!ticket) {
          await sock.sendMessage(jidReal, { text: `No encontre el ticket #${id}.` });
          return;
        }
        const adminJidReal = jidReal;
        try {
          console.log('Creando grupo con cliente: ' + ticket.jid + ' y admin: ' + adminJidReal);
          const grupo = await sock.groupCreate(`Ticket #${id} - ${ticket.nombre}`, [ticket.jid, adminJidReal]);
          tickets[id].grupoId = grupo.id;
          const invite = await sock.groupInviteCode(grupo.id);
          const link = 'https://chat.whatsapp.com/' + invite;
          tickets[id].link = link;
          await sock.sendMessage(grupo.id, { text: `Hola ${ticket.nombre}, tu ticket #${id} fue creado.\n\nVe pensando en tu pedido mientras llega el que te atendera.` });
          await sock.sendMessage(jidReal, { text: `Grupo creado para Ticket #${id} - ${ticket.nombre}\nCliente: ${ticket.nombre}\nNumero: ${ticket.numero}\nYa estas dentro del grupo, entra a atenderlo.` });
          await sock.sendMessage(ticket.jid, { text: `Listo ${ticket.nombre}, ya te cree tu grupo de ticket. Revisa tus grupos.` });
        } catch(e) {
          console.log('Fallo crear grupo al responder: ' + e.message);
          await sock.sendMessage(jidReal, { text: `No pude crear el grupo automaticamente (${e.message}). Crea el grupo manual con ${ticket.nombre} (${ticket.numero}) y agregame a mi.` });
          await sock.sendMessage(ticket.jid, { text: `Hola ${ticket.nombre}, ya llego tu delivery, dile cual es tu pedido.` });
        }
      }
    } catch(e) {
      console.log('Error en mensaje: ' + e.message);
    }
  });
}
start();
setInterval(()=>{}, 10000);
