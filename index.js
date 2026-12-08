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
      const admin = '59163604338@s.whatsapp.net';
      if(u.action === 'add' && u.participants.includes(admin)) {
        const grupoId = u.id;
        let ticketEncontrado = null;
        for(let id in tickets) { if(tickets[id].grupoId === grupoId) ticketEncontrado = tickets[id]; }
        if(!ticketEncontrado) return;
        await sock.groupRevokeInvite(grupoId);
        await sock.sendMessage(grupoId, { text: `@${ticketEncontrado.numero} ya llego tu delivery, dile cual es tu pedido.`, mentions: [ticketEncontrado.jid] });
      }
    } catch(e) { console.log('Error al revocar: ' + e.message); }
  });

  sock.ev.on('messages.upsert', async ({messages}) => {
    try {
      const m = messages[0];
      if(!m.message || m.key.fromMe) return;
      const texto = m.message.conversation || m.message.extendedTextMessage?.text || '';
      const grupoId = m.key.remoteJid;
      const admin = '59163604338@s.whatsapp.net';
      const esAdmin = grupoId === admin;

      if(texto.startsWith('!ticket') && !esAdmin) {
        const nombre = m.pushName || 'Usuario';
        const numeroCliente = m.key.remoteJid.split('@')[0];
        const motivoTexto = texto.replace('!ticket','').trim().toLowerCase();
        let motivo = 'Quiere hacer un pedido, si estas disponible escribeme.';
        if(motivoTexto.includes('delivery')) motivo = 'Quiere hacer un pedido de DELIVERY, si estas disponible escribeme.';
        if(motivoTexto && !motivoTexto.includes('delivery')) motivo = motivoTexto;
        const idTicket = contador++;
        try {
          const grupo = await sock.groupCreate(`Ticket #${idTicket} - ${nombre}`, [m.key.remoteJid]);
          const invite = await sock.groupInviteCode(grupo.id);
          const link = 'https://chat.whatsapp.com/' + invite;
          tickets[idTicket] = { jid: m.key.remoteJid, nombre: nombre, numero: numeroCliente, grupoId: grupo.id, link: link };
          await sock.sendMessage(grupo.id, { text: `Hola ${nombre}, tu ticket #${idTicket} fue creado.\n\nVe pensando en tu pedido mientras llega el que te atendera. En un momento entra a atenderte.` });
          await sock.sendMessage(admin, { text: `🚨 NUEVO TICKET #${idTicket}\nCliente: ${nombre}\nNumero: ${numeroCliente}\nMotivo: ${motivo}\n\nPara atenderlo, solo escribe:\n!responder ${idTicket}` });
          await sock.sendMessage(grupoId, { text: `Listo ${nombre}, tu ticket #${idTicket} fue creado. Revisa tus grupos, ve pensando en tu pedido mientras llega el que te atendera.` });
        } catch(e) {
          tickets[idTicket] = { jid: m.key.remoteJid, nombre: nombre, numero: numeroCliente, grupoId: null };
          await sock.sendMessage(admin, { text: `🚨 NUEVO TICKET #${idTicket}\nCliente: ${nombre}\nNumero: ${numeroCliente}\nMotivo: ${motivo}\n\nPara atenderlo, solo escribe:\n!responder ${idTicket}` });
          await sock.sendMessage(grupoId, { text: `Listo ${nombre}, tu ticket #${idTicket} fue creado. Ve pensando en tu pedido mientras llega el que te atendera.` });
        }
      }

      if(texto.startsWith('!responder') && esAdmin) {
        const partes = texto.trim().split(' ');
        const id = partes[1];
        const ticket = tickets[id];
        if(!ticket) {
          await sock.sendMessage(grupoId, { text: `No encontre el ticket #${id}.` });
          return;
        }
        if(ticket.grupoId) {
          await sock.sendMessage(grupoId, { text: `Ticket #${id} - ${ticket.nombre}\nCliente: ${ticket.nombre}\nNumero: ${ticket.numero}\nEntra con este link, solo sirve 1 vez:\n${ticket.link}` });
          await sock.sendMessage(ticket.grupoId, { text: `El delivery ya viene en camino para atenderte, ${ticket.nombre}. Ve pensando en tu pedido.` });
        } else {
          await sock.sendMessage(ticket.jid, { text: `Hola ${ticket.nombre}, ya llego tu delivery, dile cual es tu pedido.` });
          await sock.sendMessage(grupoId, { text: `Ya le avise a ${ticket.nombre} (Ticket #${id}) que ya llegaste.` });
        }
      }
    } catch(e) {
      console.log('Error en mensaje: ' + e.message);
    }
  });
}
start();
setInterval(()=>{}, 10000);
