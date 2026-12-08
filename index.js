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

// === FUNCION NUEVA PARA BOTONES QUE SI APARECEN ===
async function enviarBotones(sock, jid, texto, botones, footer = 'Delivery Bot') {
  // botones = [{id: 'si_delivery', texto: 'Sí ✅'}]
  const listaBotones = botones.map(b => ({
    name: 'quick_reply',
    buttonParamsJson: JSON.stringify({ display_text: b.texto, id: b.id })
  }));
  await sock.sendMessage(jid, {
    viewOnceMessage: {
      message: {
        interactiveMessage: {
          body: { text: texto },
          footer: { text: footer },
          header: { title: 'Delivery Bot', hasMediaAttachment: false },
          nativeFlowMessage: { buttons: listaBotones }
        }
      }
    }
  });
}

async function enviarPreguntaDelivery(sock, jid) {
  const saludo = saludoSegunHora();
  await enviarBotones(sock, jid, `${saludo} 👋\n¿Necesitas delivery?`, [
    { id: 'si_delivery', texto: 'Sí ✅' },
    { id: 'no_delivery', texto: 'No ❌' }
  ]);
}

async function enviarBotonAhoraNecesito(sock, jid) {
  await enviarBotones(sock, jid, `Dale, tranquilo. Si en algún momento necesitas, dimelo aquí 👇`, [
    { id: 'ahora_necesito', texto: 'Ahora necesito un delivery 🛵' }
  ]);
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
    await enviarBotones(sock, grupoId, `Si no quisiste abrir ticket, puedes cerrarlo aquí 👇`, [
      { id: `cerrar_inicio_${ticket.id}`, texto: '❌ Cerrar ticket' }
    ]);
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
    tickets[idTicket] = { id: idTicket, jid: jidLid, jidPn: jidPn, nombre: nombre, numero: numeroReal, grupoId: grupo.id };
    await sock.sendMessage(grupo.id, { text: `Hola ${nombre}, tu ticket #${idTicket} fue creado.\n\nVe pensando en tu pedido mientras llega el que te atendera.` });
    await enviarBotones(sock, adminPn, `🚨 NUEVO TICKET #${idTicket}\nCliente: ${nombre}\nNumero: ${numeroReal}\nMotivo: Quiere hacer un pedido de DELIVERY.\n\n¿Quieres atenderlo?`, [
      { id: `responder_${idTicket}`, texto: `🛵 Agarrar pedido - ${nombre}` }
    ]);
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
      const texto = m.message.conversation || m.message.extendedTextMessage?.text || m.message.interactiveResponseMessage?.body?.text || '';

      // === DETECTAR BOTON NUEVO ===
      let botonId = m.message.buttonsResponseMessage?.selectedButtonId || m.message.templateButtonReplyMessage?.selectedId || null;
      // Formato nuevo: viene en nativeFlowResponseMessage
      if(m.message.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson) {
        try {
          const params = JSON.parse(m.message.interactiveResponseMessage.nativeFlowResponseMessage.paramsJson);
          botonId = params.id;
        } catch(e) {}
      }
      // Si el usuario escribió el id como texto, también sirve
      if(!botonId && texto.startsWith('si_delivery')) botonId = 'si_delivery';

      const jidLid = m.key.remoteJid;
      const jidPn = m.key.remoteJidAlt || m.key.remoteJid;
      const numeroReal = jidPn.split('@')[0];
      const esAdmin = jidLid.includes('59163604338') || jidPn.includes('59163604338') || (m.key.participant && m.key.participant.includes('59163604338'));
      const adminPn = '59163604338@s.whatsapp.net';
      const esGrupo = jidLid.endsWith('@g.us');
      const nombre = m.pushName || 'Usuario';

      if(botonId && esGrupo) {
        if(botonId.startsWith('cerrar_inicio_')) {
          const id = botonId.replace('cerrar_inicio_', '');
          await enviarBotones(sock, jidLid, `¿Seguro que quieres cerrar el Ticket #${id}? Se borrará el grupo.`, [
            { id: `confirmar_cerrar_${id}`, texto: '✅ Sí, cerrar' },
            { id: `cancelar_cerrar_${id}`, texto: '❌ No, seguir' }
          ]);
          return;
        }
        if(botonId.startsWith('confirmar_cerrar_')) {
          const id = botonId.replace('confirmar_cerrar_', '');
          await cerrarTicketDefinitivo(sock, jidLid, id, adminPn);
          return;
        }
        if(botonId.startsWith('cancelar_cerrar_')) {
          await sock.sendMessage(jidLid, { text: `Dale, seguimos con tu pedido 👍` });
          return;
        }
        if(botonId.startsWith('si_cerrar_')) {
          const id = botonId.replace('si_cerrar_', '');
          await cerrarTicketDefinitivo(sock, jidLid, id, adminPn);
          return;
        }
        if(botonId.startsWith('no_cerrar_')) {
          await sock.sendMessage(jidLid, { text: `Dale, seguimos con tu pedido. Cuando ya lo recibas, dime y lo cerramos 👍` });
          return;
        }
      }

      if(botonId && !esGrupo) {
        if(botonId === 'si_delivery') { await crearTicket(sock, jidLid, jidPn, nombre, numeroReal, adminPn); return; }
        if(botonId === 'no_delivery') { await enviarBotonAhoraNecesito(sock, jidLid); return; }
        if(botonId === 'ahora_necesito') { await enviarPreguntaDelivery(sock, jidLid); return; }
        if(botonId.startsWith('responder_') && esAdmin) {
          const id = botonId.replace('responder_', '');
          const ticket = tickets[id];
          if(!ticket || !ticket.grupoId) { await sock.sendMessage(jidLid, { text: `No encontre el grupo del ticket #${id}.` }); return; }
          await meterAdminAlGrupo(sock, ticket.grupoId, ticket, adminPn, jidLid);
          return;
        }
      }

      if(!esGrupo && !esAdmin) {
        const t = texto.toLowerCase().trim();
        if(t === 'hola' || t === 'buenas' || t === 'buenos dias' || t === 'buenas tardes' || t === 'buenas noches' || t === 'holaa') {
          await enviarPreguntaDelivery(sock, jidLid);
          return;
        }
        // RESPALDO: si el cliente escribe 1 o 2 porque no le salen botones
        if(t === '1' || t === 'si' || t === 'sí') { await crearTicket(sock, jidLid, jidPn, nombre, numeroReal, adminPn); return; }
        if(t === '2' || t === 'no') { await enviarBotonAhoraNecesito(sock, jidLid); return; }
      }
      if(texto.startsWith('!ticket') && !esAdmin && !esGrupo) {
        await crearTicket(sock, jidLid, jidPn, nombre, numeroReal, adminPn);
      }
      if(texto.startsWith('!responder') && esAdmin && !esGrupo) {
        const id = texto.trim().split(' ')[1];
        const ticket = tickets[id];
        if(!ticket || !ticket.grupoId) { await sock.sendMessage(jidLid, { text: `No encontre el ticket #${id}.` }); return; }
        await meterAdminAlGrupo(sock, ticket.grupoId, ticket, adminPn, jidLid);
      }
      if(texto.trim() === '!cerrar' && esGrupo && esAdmin) {
        let idTicket = null;
        for(let id in tickets) { if(tickets[id].grupoId === jidLid) idTicket = id; }
        const ticket = tickets[idTicket];
        await enviarBotones(sock, jidLid, `@${ticket ? ticket.numero : ''} ¿Ya recibiste tu pedido? Si es así cierra el ticket 👇`, [
          { id: `si_cerrar_${idTicket}`, texto: '✅ Sí, cerrar' },
          { id: `no_cerrar_${idTicket}`, texto: '❌ No' }
        ]);
        return;
      }
    } catch(e) { console.log('Error: ' + e.message); }
  });
}
start();
setInterval(()=>{}, 10000);
