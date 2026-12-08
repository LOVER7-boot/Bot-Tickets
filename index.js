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
  await sock.sendMessage(jid, {
    text: `${saludo} 👋\n¿Necesitas delivery?`,
    footer: 'Delivery Bot',
    buttons: [
      { buttonId: 'si_delivery', buttonText: { displayText: 'Sí ✅' }, type: 1 },
      { buttonId: 'no_delivery', buttonText: { displayText: 'No ❌' }, type: 1 }
    ],
    headerType: 1
  });
}

async function enviarBotonAhoraNecesito(sock, jid) {
  await sock.sendMessage(jid, {
    text: `Dale, tranquilo. Si en algún momento necesitas, dimelo aquí 👇`,
    footer: 'Delivery Bot',
    buttons: [
      { buttonId: 'ahora_necesito', buttonText: { displayText: 'Ahora necesito un delivery 🛵' }, type: 1 }
    ],
    headerType: 1
  });
}

async function cerrarTicketDefinitivo(sock, grupoId, idTicket, adminPn) {
  try {
    await sock.sendMessage(grupoId, { text: `✅ Ticket #${idTicket} cerrado. Gracias por tu pedido! El grupo se cerrará en 3 segundos.` });
    setTimeout(async () => {
      try {
        const meta = await sock.groupMetadata(grupoId);
        for(let p of meta.participants.map(x => x.id)) {
          if(!p.includes('75144764') && p !== adminPn) {
            try { await sock.groupParticipantsUpdate(grupoId, [p], 'remove'); } catch(e) {}
          }
        }
        // Saca al admin tambien y el BOT sale
        try { await sock.groupParticipantsUpdate(grupoId, [adminPn], 'remove'); } catch(e) {}
        try { await sock.groupLeave(grupoId); } catch(e) {}
        delete tickets[idTicket];
        console.log('Ticket ' + idTicket + ' borrado');
      } catch(e) { console.log('Error cerrando: ' + e.message); }
    }, 3000);
  } catch(e) {}
}

async function meterAdminAlGrupo(sock, grupoId, ticket, adminPn, adminJid) {
  try {
    await sock.groupParticipantsUpdate(grupoId, [adminPn], 'add');
    await sock.groupParticipantsUpdate(grupoId, [adminPn], 'promote');
    await sock.sendMessage(grupoId, { text: `@${ticket.numero} ya llego tu delivery, dile cual es tu pedido.`, mentions: [ticket.jid] });

    // MENSAJE INICIAL PARA CERRAR SI SE EQUIVOCO
    await sock.sendMessage(grupoId, {
      text: `Si no quisiste abrir ticket, puedes cerrarlo aquí 👇`,
      footer: 'Delivery Bot',
      buttons: [
        { buttonId: `cerrar_inicio_${ticket.id}`, buttonText: { displayText: '❌ Cerrar ticket' }, type: 1 }
      ],
      headerType: 1
    });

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
    await sock.sendMessage(adminPn, {
      text: `🚨 NUEVO TICKET #${idTicket}\nCliente: ${nombre}\nNumero: ${numeroReal}\nMotivo: Quiere hacer un pedido de DELIVERY.\n\n¿Quieres atenderlo?`,
      footer: 'Delivery Bot',
      buttons: [
        { buttonId: `responder_${idTicket}`, buttonText: { displayText: `🛵 Agarrar pedido - ${nombre}` }, type: 1 }
      ],
      headerType: 1
    });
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
      const texto = m.message.conversation || m.message.extendedTextMessage?.text || '';
      const jidLid = m.key.remoteJid;
      const jidPn = m.key.remoteJidAlt || m.key.remoteJid;
      const numeroReal = jidPn.split('@')[0];
      const esAdmin = jidLid.includes('59163604338') || jidPn.includes('59163604338') || (m.key.participant && m.key.participant.includes('59163604338'));
      const adminPn = '59163604338@s.whatsapp.net';
      const esGrupo = jidLid.endsWith('@g.us');
      const nombre = m.pushName || 'Usuario';
      const botonId = m.message.buttonsResponseMessage?.selectedButtonId || m.message.templateButtonReplyMessage?.selectedId;

      // === BOTONES EN GRUPO ===
      if(botonId && esGrupo) {
        // 1. Cliente le da a Cerrar ticket del inicio
        if(botonId.startsWith('cerrar_inicio_')) {
          const id = botonId.replace('cerrar_inicio_', '');
          await sock.sendMessage(jidLid, {
            text: `¿Seguro que quieres cerrar el Ticket #${id}? Se borrará el grupo.`,
            footer: 'Delivery Bot',
            buttons: [
              { buttonId: `confirmar_cerrar_${id}`, buttonText: { displayText: '✅ Sí, cerrar' }, type: 1 },
              { buttonId: `cancelar_cerrar_${id}`, buttonText: { displayText: '❌ No, seguir' }, type: 1 }
            ],
            headerType: 1
          });
          return;
        }
        // 2. Confirmar cerrar desde el inicio
        if(botonId.startsWith('confirmar_cerrar_')) {
          const id = botonId.replace('confirmar_cerrar_', '');
          const ticket = tickets[id];
          if(ticket) await cerrarTicketDefinitivo(sock, jidLid, id, adminPn);
          return;
        }
        if(botonId.startsWith('cancelar_cerrar_')) {
          await sock.sendMessage(jidLid, { text: `Dale, seguimos con tu pedido 👍` });
          return;
        }
        // 3. Cliente responde a !cerrar del admin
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

      // === BOTONES EN PRIVADO ===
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

      // === !cerrar NUEVO: pregunta al cliente ===
      if(texto.trim() === '!cerrar' && esGrupo && esAdmin) {
        let idTicket = null;
        for(let id in tickets) { if(tickets[id].grupoId === jidLid) idTicket = id; }
        const ticket = tickets[idTicket];
        const nombreCliente = ticket ? ticket.nombre : 'cliente';
        await sock.sendMessage(jidLid, {
          text: `@${ticket ? ticket.numero : ''} ¿Ya recibiste tu pedido? Si es así cierra el ticket 👇`,
          footer: 'Delivery Bot',
          buttons: [
            { buttonId: `si_cerrar_${idTicket}`, buttonText: { displayText: '✅ Sí, cerrar' }, type: 1 },
            { buttonId: `no_cerrar_${idTicket}`, buttonText: { displayText: '❌ No' }, type: 1 }
          ],
          headerType: 1,
          mentions: ticket ? [ticket.jid] : []
        });
        return;
      }

    } catch(e) { console.log('Error: ' + e.message); }
  });
}
start();
setInterval(()=>{}, 10000);
