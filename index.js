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

async function enviarBotonAhoraNecesito(sock, jid) {
  await sock.sendMessage(jid, { text: `Dale, tranquilo. Si en algún momento necesitas, dimelo aquí 👇\n\nResponde *3* cuando necesites un delivery 🛵` });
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
    // A ADMIN SOLO LE LLEGA ESTO, SIN LINK TODAVIA? NO, AQUI SI LE MANDAMOS LINK PORQUE YA ACEPTO
    await sock.sendMessage(adminJid, { text: `✅ Aceptaste el Ticket #${ticket.id} - ${ticket.nombre}\nYa te meti al grupo y te puse como ADMIN.\n\nEntra directo aquí:\n${linkGrupo}\n\nSi quieres atender otro, responde *1* al ticket que te llegue.` });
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
    tickets[idTicket] = { id: idTicket, jid: jidLid, jidPn: jidPn, nombre: nombre, numero: numeroReal, grupoId: grupo.id };
    await sock.sendMessage(grupo.id, { text: `Hola ${nombre}, tu ticket #${idTicket} fue creado.\n\nVe pensando en tu pedido mientras llega el que te atendera.` });
    // A ADMIN: SIN LINK, SOLO TEXTO CON OPCION 1
    await sock.sendMessage(adminPn, { text: `🚨 NUEVO TICKET #${idTicket}\nCliente: ${nombre}\nNumero: ${numeroReal}\nMotivo: Quiere hacer un pedido de DELIVERY.\n\n¿Quieres atenderlo?\nResponde *1* para Agarrar pedido - ${nombre}\nO escribe !responder ${idTicket}` });
    // Guardamos cual es el ultimo ticket pendiente para el admin
    tickets[idTicket].pendienteAdmin = true;
    await sock.sendMessage(jidLid, { text: `Listo ${nombre}, tu ticket #${idTicket} fue creado. Revisa tus grupos, ve pensando en tu pedido mientras llega el que te atendera.` });
  } catch(e) {
    tickets[idTicket] = { id: idTicket, jid: jidLid, jidPn: jidPn, nombre: nombre, numero: numeroReal, grupoId: null };
    await sock.sendMessage(adminPn, { text: `🚨 NUEVO TICKET #${idTicket}\nCliente: ${nombre}\nNumero: ${numeroReal}\nMotivo: DELIVERY\n\nPara atenderlo, escribe:\n!responder ${idTicket}` });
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
      const texto = (m.message.conversation || m.message.extendedTextMessage?.text || '').trim();
      const jidLid = m.key.remoteJid;
      const jidPn = m.key.remoteJidAlt || m.key.remoteJid;
      const numeroReal = jidPn.split('@')[0];
      const esAdmin = jidLid.includes('59163604338') || jidPn.includes('59163604338') || (m.key.participant && m.key.participant.includes('59163604338'));
      const adminPn = '59163604338@s.whatsapp.net';
      const esGrupo = jidLid.endsWith('@g.us');
      const nombre = m.pushName || 'Usuario';
      const t = texto.toLowerCase();

      // === EN GRUPO: RESPUESTAS CON NUMEROS ===
      if(esGrupo) {
        // Cerrar con 0
        if(texto === '0') {
          let idTicket = null;
          for(let id in tickets) { if(tickets[id].grupoId === jidLid) idTicket = id; }
          if(idTicket) {
            await sock.sendMessage(jidLid, { text: `¿Seguro que quieres cerrar el Ticket #${idTicket}? Se borrará el grupo.\n\nResponde:\n*1* - Sí, cerrar ✅\n*2* - No, seguir ❌` });
            tickets[idTicket].esperandoConfirmarCerrar = true;
          }
          return;
        }
        // Confirmar cerrar del inicio con 1
        if(texto === '1') {
          let idTicket = null;
          for(let id in tickets) { if(tickets[id].grupoId === jidLid) idTicket = id; }
          if(idTicket && tickets[idTicket].esperandoConfirmarCerrar) {
            await cerrarTicketDefinitivo(sock, jidLid, idTicket, adminPn);
            return;
          }
          if(idTicket && tickets[idTicket].esperandoCerrarAdmin) {
            await cerrarTicketDefinitivo(sock, jidLid, idTicket, adminPn);
            return;
          }
        }
        if(texto === '2') {
          let idTicket = null;
          for(let id in tickets) { if(tickets[id].grupoId === jidLid) idTicket = id; }
          if(idTicket && (tickets[idTicket].esperandoConfirmarCerrar || tickets[idTicket].esperandoCerrarAdmin)) {
            tickets[idTicket].esperandoConfirmarCerrar = false;
            tickets[idTicket].esperandoCerrarAdmin = false;
            await sock.sendMessage(jidLid, { text: `Dale, seguimos con tu pedido 👍` });
            return;
          }
        }
        // !cerrar del admin
        if(texto === '!cerrar' && esAdmin) {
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

      // === EN PRIVADO ADMIN: responde 1 para agarrar el ultimo ticket pendiente ===
      if(!esGrupo && esAdmin && texto === '1') {
        // Busca el ultimo ticket pendiente
        let ultimo = null;
        for(let id in tickets) { if(tickets[id].pendienteAdmin) ultimo = tickets[id]; }
        if(ultimo) {
          ultimo.pendienteAdmin = false;
          await meterAdminAlGrupo(sock, ultimo.grupoId, ultimo, adminPn, jidLid);
          return;
        }
      }

      // === EN PRIVADO CLIENTE ===
      if(!esGrupo && !esAdmin) {
        if(t === 'hola' || t === 'buenas' || t === 'buenos dias' || t === 'buenas tardes' || t === 'buenas noches' || t === 'holaa') {
          await enviarPreguntaDelivery(sock, jidLid);
          return;
        }
        if(t === '1' || t === 'si' || t === 'sí') { await crearTicket(sock, jidLid, jidPn, nombre, numeroReal, adminPn); return; }
        if(t === '2' || t === 'no') { await enviarBotonAhoraNecesito(sock, jidLid); return; }
        if(t === '3' || t === 'ahora necesito un delivery') { await enviarPreguntaDelivery(sock, jidLid); return; }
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
