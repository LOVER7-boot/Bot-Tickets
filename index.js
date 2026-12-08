const { default: makeWASocket, useMultiFileAuthState } = require('@whiskeysockets/baileys');
const pino = require('pino');
let tickets = {};
let contador = 1;

function saludoSegunHora() {
  const hora = new Date().getHours();
  if(hora >= 6 && hora < 12) return 'Buenos días';
  if(hora >= 12 && hora < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

async function enviarPreguntaDelivery(sock, jid) {
  const saludo = saludoSegunHora();
  await sock.sendMessage(jid, { text: `${saludo} 👋\n¿Necesitas delivery?\n\nResponde:\n*1* - Para SÍ ✅\n*2* - Para NO ❌` });
}

async function cerrarTicketDefinitivo(sock, grupoId, idTicket, adminPn) {
  try {
    await sock.sendMessage(grupoId, { text: `✅ Ticket #${idTicket} cerrado. Gracias por tu pedido! El grupo se cerrará en 3 segundos.` });
    setTimeout(async () => {
      try {
        const meta = await sock.groupMetadata(grupoId);
        for(let p of meta.participants.map(x => x.id)) {
          if(!p.includes('67890700') && p !== adminPn) {
            try { await sock.groupParticipantsUpdate(grupoId, [p], 'remove'); } catch(e) {}
          }
        }
        try { await sock.groupParticipantsUpdate(grupoId, [adminPn], 'remove'); } catch(e) {}
        try { await sock.groupLeave(grupoId); } catch(e) {}
        delete tickets[idTicket];
      } catch(e) {}
    }, 3000);
  } catch(e) {}
}

async function meterAdminAlGrupo(sock, grupoId, ticket, adminPn, adminJid) {
  try {
    await sock.groupParticipantsUpdate(grupoId, [adminPn], 'add');
    await sock.groupParticipantsUpdate(grupoId, [adminPn], 'promote');
    await sock.sendMessage(grupoId, { text: `@${ticket.numero} ya llego tu delivery, dile cual es tu pedido.`, mentions: [ticket.jid] });
    await sock.sendMessage(grupoId, { text: `Si no quisiste abrir ticket, puedes cerrarlo aquí 👇\n\nResponde *0* para Cerrar ticket ❌` });
    let linkGrupo = '';
    try {
      const invite = await sock.groupInviteCode(grupoId);
      linkGrupo = `https://chat.whatsapp.com/${invite}`;
    } catch(e) { linkGrupo = 'Busca el grupo Ticket #' + ticket.id; }
    await sock.sendMessage(adminJid, { text: `✅ Aceptaste el Ticket #${ticket.id} - ${ticket.nombre}\nYa te meti al grupo y te puse como ADMIN.\n\nEntra directo aquí:\n${linkGrupo}` });
  } catch(e) {
    try {
      const invite = await sock.groupInviteCode(grupoId);
      await sock.sendMessage(adminJid, { text: `No pude meterte automatico. Entra con este link:\nhttps://chat.whatsapp.com/${invite}` });
    } catch(e2) {}
  }
}

async function crearTicket(sock, jidLid, jidPn, nombre, numeroReal, adminPn) {
  const idTicket = contador++;
  try {
    const grupo = await sock.groupCreate(`Ticket #${idTicket} - ${nombre}`, [jidPn]);
    tickets[idTicket] = { id: idTicket, jid: jidLid, jidPn: jidPn, nombre: nombre, numero: numeroReal, grupoId: grupo.id, pendienteAdmin: true };
    await sock.sendMessage(grupo.id, { text: `Hola ${nombre}, tu ticket #${idTicket} fue creado.\n\nVe pensando en tu pedido mientras llega el que te atendera.` });
    await sock.sendMessage(adminPn, { text: `🚨 NUEVO TICKET #${idTicket}\nCliente: ${nombre}\nNumero: ${numeroReal}\nMotivo: Quiere hacer un pedido de DELIVERY.\n\n¿Quieres atenderlo?\nResponde *1* para Agarrar pedido - ${nombre}\nO escribe !responder ${idTicket}` });
    await sock.sendMessage(jidLid, { text: `Listo ${nombre}, tu ticket #${idTicket} fue creado. Revisa tus grupos, ve pensando en tu pedido mientras llega el que te atendera.` });
  } catch(e) {
    await sock.sendMessage(jidLid, { text: `Hubo un error creando tu ticket, escribe !ticket` });
  }
}

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState('auth');
  const sock = makeWASocket({ logger: pino({level:'silent'}), auth: state, printQRInTerminal: false });
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', (u) => {
    if(u.connection === 'open') console.log('CONECTADO!');
    if(u.connection === 'close') setTimeout(start, 5000);
  });
  if (!state.creds.registered) {
    const numeroBot = process.env.BOT_NUMBER;
    const pedirCodigo = async () => {
      try { const code = await sock.requestPairingCode(numeroBot); console.log('TU CODIGO ES: ' + code); } catch(e) { setTimeout(pedirCodigo, 10000); }
    };
    setTimeout(pedirCodigo, 8000);
  }
  sock.ev.on('messages.upsert', async ({messages}) => {
    try {
      const m = messages[0];
      if(!m.message || m.key.fromMe) return;
      // Leemos TODAS las formas en que puede venir el mensaje
      let texto = (m.message.conversation || m.message.extendedTextMessage?.text || m.message.extendedTextMessage?.contextInfo?.quotedMessage?.conversation || '').trim();
      // Si viene citado, nos quedamos con lo que TU escribiste, no con lo citado
      if(m.message.extendedTextMessage?.text) texto = m.message.extendedTextMessage.text.trim();
      // Si igual viene largo, sacamos solo el ultimo caracter si es 1, 2, 3, 0
      let t = texto.toLowerCase().trim();
      // Si el usuario solo escribio 1 al final, lo tomamos como 1
      if(t.length > 1 && (t.endsWith(' 1') || t.endsWith('\n1'))) t = '1';
      if(t.length > 1 && (t.endsWith(' 2') || t.endsWith('\n2'))) t = '2';

      console.log('LLEGO:', JSON.stringify(t), 'de', m.key.remoteJid);

      const jidLid = m.key.remoteJid;
      const jidPn = m.key.remoteJidAlt || m.key.remoteJid;
      const numeroReal = jidPn.split('@')[0];
      const esAdmin = jidLid.includes('59163604338') || jidPn.includes('59163604338') || (m.key.participant && m.key.participant.includes('59163604338'));
      const adminPn = '59163604338@s.whatsapp.net';
      const esGrupo = jidLid.endsWith('@g.us');
      const nombre = m.pushName || 'Usuario';

      if(esGrupo) {
        if(t === '0') {
          let idTicket = null;
          for(let id in tickets) { if(tickets[id].grupoId === jidLid) idTicket = id; }
          if(idTicket) {
            await sock.sendMessage(jidLid, { text: `¿Seguro que quieres cerrar el Ticket #${idTicket}? Se borrará el grupo.\n\nResponde:\n*1* - Sí, cerrar ✅\n*2* - No, seguir ❌` });
            tickets[idTicket].esperandoConfirmarCerrar = true;
          }
          return;
        }
        if(t === '1') {
          let idTicket = null;
          for(let id in tickets) { if(tickets[id].grupoId === jidLid) idTicket = id; }
          if(idTicket && (tickets[idTicket].esperandoConfirmarCerrar || tickets[idTicket].esperandoCerrarAdmin)) {
            await cerrarTicketDefinitivo(sock, jidLid, idTicket, adminPn);
            return;
          }
        }
        if(t === '2') {
          let idTicket = null;
          for(let id in tickets) { if(tickets[id].grupoId === jidLid) idTicket = id; }
          if(idTicket && (tickets[idTicket].esperandoConfirmarCerrar || tickets[idTicket].esperandoCerrarAdmin)) {
            tickets[idTicket].esperandoConfirmarCerrar = false;
            tickets[idTicket].esperandoCerrarAdmin = false;
            await sock.sendMessage(jidLid, { text: `Dale, seguimos con tu pedido 👍` });
            return;
          }
        }
        if(t === '!cerrar' && esAdmin) {
          let idTicket = null;
          for(let id in tickets) { if(tickets[id].grupoId === jidLid) idTicket = id; }
          const ticket = tickets[idTicket];
          if(ticket) {
            ticket.esperandoCerrarAdmin = true;
            await sock.sendMessage(jidLid, { text: `@${ticket.numero} ¿Ya recibiste tu pedido? Si es así cierra el ticket 👇\n\nResponde:\n*1* - Sí, cerrar ✅\n*2* - No ❌`, mentions: [ticket.jid] });
          }
          return;
        }
        return;
      }

      // === ADMIN: 1 para agarrar ===
      if(!esGrupo && esAdmin && t === '1') {
        let ultimo = null;
        for(let id in tickets) { if(tickets[id].pendienteAdmin) ultimo = tickets[id]; }
        if(ultimo) {
          ultimo.pendienteAdmin = false;
          await meterAdminAlGrupo(sock, ultimo.grupoId, ultimo, adminPn, jidLid);
          return;
        }
      }

      // === CLIENTE: EL 1 VA PRIMERO, ANTES QUE HOLA ===
      if(!esGrupo && !esAdmin) {
        if(t === '1' || t === 'si' || t === 'sí' || t === 'quiero') {
          console.log('CREANDO TICKET PARA', nombre);
          await crearTicket(sock, jidLid, jidPn, nombre, numeroReal, adminPn);
          return;
        }
        if(t === '2' || t === 'no') {
          await sock.sendMessage(jidLid, { text: `Dale, tranquilo. Si en algún momento necesitas, dimelo aquí 👇\n\nResponde *3* cuando necesites un delivery 🛵` });
          return;
        }
        if(t === '3') { await enviarPreguntaDelivery(sock, jidLid); return; }
        if(t === 'hola' || t === 'buenas' || t === 'buenos dias' || t === 'buenas tardes' || t === 'buenas noches' || t === 'holaa') {
          await enviarPreguntaDelivery(sock, jidLid);
          return;
        }
      }

      if(texto.startsWith('!ticket') && !esAdmin && !esGrupo) {
        await crearTicket(sock, jidLid, jidPn, nombre, numeroReal, adminPn);
      }
      if(texto.startsWith('!responder') && esAdmin && !esGrupo) {
        const id = texto.trim().split(' ')[1];
        const ticket = tickets[id];
        if(!ticket || !ticket.grupoId) { await sock.sendMessage(jidLid, { text: `No encontre el ticket #${id}.` }); return; }
        ticket.pendienteAdmin = false;
        await meterAdminAlGrupo(sock, ticket.grupoId, ticket, adminPn, jidLid);
      }
    } catch(e) { console.log('Error: ' + e.message); }
  });
}
start();
setInterval(()=>{}, 10000);
