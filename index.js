const { default: makeWASocket, useMultiFileAuthState } = require('@whiskeysockets/baileys');
const pino = require('pino');
let tickets = {};
let contador = 1;
let gruposPool = [];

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

function obtenerGrupoLibre() {
  return gruposPool.find(g => !g.ocupado);
}

async function liberarGrupo(sock, grupoId, ticketId) {
  try {
    const meta = await sock.groupMetadata(grupoId);
    for(let p of meta.participants.map(x => x.id)) {
      if(!p.includes('67890700')) {
        try { await sock.groupParticipantsUpdate(grupoId, [p], 'remove'); } catch(e) {}
      }
    }
    try { await sock.groupUpdateSubject(grupoId, `Ticket - Disponible`); } catch(e) {}
    const g = gruposPool.find(x => x.id === grupoId);
    if(g) { g.ocupado = false; g.ticketId = null; }
    if(ticketId) delete tickets[ticketId];
    console.log('Grupo liberado:', grupoId);
  } catch(e) {}
}

async function cerrarTicketDefinitivo(sock, grupoId, idTicket, adminPn) {
  try {
    await sock.sendMessage(grupoId, { text: `✅ Ticket #${idTicket} cerrado. Gracias por tu pedido! El grupo se cerrará en 3 segundos.` });
    setTimeout(async () => { await liberarGrupo(sock, grupoId, idTicket); }, 3000);
  } catch(e) {}
}

async function meterAdminAlGrupo(sock, grupoId, ticket, adminPn, adminJid) {
  try {
    await sock.groupParticipantsUpdate(grupoId, [adminPn], 'add');
    await sock.groupParticipantsUpdate(grupoId, [adminPn], 'promote');
    await sock.sendMessage(grupoId, { text: `@${ticket.numero} ya llego tu delivery, dile cual es tu pedido.`, mentions: [ticket.jid] });
    await sock.sendMessage(grupoId, { text: `Si no quisiste abrir ticket, puedes cerrarlo aquí 👇\n\nResponde *0* para Cerrar ticket ❌` });
    let linkGrupo = '';
    try { const invite = await sock.groupInviteCode(grupoId); linkGrupo = `https://chat.whatsapp.com/${invite}`; } catch(e) { linkGrupo = 'Busca el grupo Ticket #' + ticket.id; }
    await sock.sendMessage(adminJid, { text: `✅ Aceptaste el Ticket #${ticket.id} - ${ticket.nombre}\nYa te meti al grupo y te puse como ADMIN.\n\nEntra directo aquí:\n${linkGrupo}` });
  } catch(e) {
    try { const invite = await sock.groupInviteCode(grupoId); await sock.sendMessage(adminJid, { text: `No pude meterte automatico. Entra con este link:\nhttps://chat.whatsapp.com/${invite}` }); } catch(e2) {}
  }
}

async function crearTicket(sock, jidLid, jidPn, nombre, numeroReal, adminPn, adminJidReal) {
  for(let id in tickets) {
    if(tickets[id].jid === jidLid && tickets[id].grupoId) {
      await sock.sendMessage(jidLid, { text: `Ya tienes un ticket abierto #${id}. Revisa tus grupos.` });
      await sock.sendMessage(adminJidReal || adminPn, { text: `🔔 El cliente ${nombre} (${numeroReal}) volvió a escribir, pero ya tiene el Ticket #${id} abierto.\n\nSi quieres atenderlo, escribe:\n!responder ${id}` });
      return;
    }
  }
  const grupoLibre = obtenerGrupoLibre();
  if(!grupoLibre) {
    await sock.sendMessage(jidLid, { text: `Estamos llenos ahora mismo, espera unos minutos y escribe !ticket de nuevo 🙏` });
    await sock.sendMessage(adminJidReal || adminPn, { text: `⚠️ ${nombre} quiso abrir ticket pero los 10 grupos están ocupados.` });
    return;
  }
  const idTicket = contador++;
  const grupoId = grupoLibre.id;
  grupoLibre.ocupado = true;
  grupoLibre.ticketId = idTicket;
  tickets[idTicket] = { id: idTicket, jid: jidLid, jidPn: jidPn, nombre: nombre, numero: numeroReal, grupoId: grupoId, pendienteAdmin: true };
  try { await sock.groupUpdateSubject(grupoId, `Ticket #${idTicket} - ${nombre}`); } catch(e) {}

  let clienteDentro = false;
  try { await sock.groupParticipantsUpdate(grupoId, [jidLid], 'add'); clienteDentro = true; console.log('METIDO con LID'); } catch(e1) {
    console.log('Fallo LID:', e1.message);
    try { await sock.groupParticipantsUpdate(grupoId, [jidPn], 'add'); clienteDentro = true; console.log('METIDO con PN'); } catch(e2) { console.log('Fallo PN:', e2.message); }
  }
  await new Promise(r => setTimeout(r, 2000));
  if(clienteDentro) {
    await sock.sendMessage(grupoId, { text: `Hola @${numeroReal} 👋 Bienvenido!\n\nTu ticket #${idTicket} fue creado.\n\nEspera a tu delivery, enseguida atenderá tu pedido.\nVe pensando en qué quieres pedir 🍔🍕`, mentions: [jidLid] });
    await sock.sendMessage(jidLid, { text: `Listo ${nombre}, ya te metí al grupo de tu ticket #${idTicket}. Revisa tus grupos.` });
  } else {
    try { const code = await sock.groupInviteCode(grupoId); await sock.sendMessage(jidLid, { text: `No te pude meter directo porque no tienes guardado mi número.\n\nGuardame como "Delivery Bot" (67890700) y entra aquí 👇\nhttps://chat.whatsapp.com/${code}` }); } catch(e) {}
  }
  await sock.sendMessage(adminJidReal || adminPn, { text: `🚨 NUEVO TICKET #${idTicket}\nCliente: ${nombre}\nNumero: ${numeroReal}\nMotivo: Quiere hacer un pedido de DELIVERY.\n\n¿Quieres atenderlo?\nResponde *1* para Agarrar pedido - ${nombre}\nO escribe !responder ${idTicket}` });
}

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState('auth');
  const sock = makeWASocket({ logger: pino({level:'silent'}), auth: state, printQRInTerminal: false });
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', async (u) => {
    if(u.connection === 'open') {
      console.log('CONECTADO!');
      try {
        const grupos = await sock.groupFetchAllParticipating();
        gruposPool = [];
        for(let id in grupos) {
          const g = grupos[id];
          if(g.subject && g.subject.toLowerCase().includes('ticket')) {
            const soloBot = g.participants.length <= 1;
            gruposPool.push({ id: id, ocupado: !soloBot, ticketId: null });
            console.log('POOL:', g.subject, soloBot ? 'LIBRE' : 'OCUPADO');
          }
        }
        console.log('Total pool:', gruposPool.length);
      } catch(e) {}
    }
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
      let texto = (m.message.conversation || m.message.extendedTextMessage?.text || '').trim();
      if(m.message.extendedTextMessage?.text) texto = m.message.extendedTextMessage.text.trim();
      let t = texto.toLowerCase().trim();
      if(t.length > 1 && (t.endsWith(' 1') || t.endsWith('\n1'))) t = '1';
      if(t.length > 1 && (t.endsWith(' 2') || t.endsWith('\n2'))) t = '2';
      console.log('LLEGO:', JSON.stringify(t), 'de', m.key.remoteJid, 'alt:', m.key.remoteJidAlt, 'participant:', m.key.participant, 'pushName:', m.pushName);

      const jidLid = m.key.remoteJid;
      const jidPn = m.key.remoteJidAlt || m.key.remoteJid;
      const numeroReal = jidPn.split('@')[0];
      // === DETECCION DE ADMIN NUEVA, QUE SI FUNCIONA CON LID ===
      // Revisamos TODOS los campos, y tambien si el numero termina en 63604338
      const todosIds = [jidLid, jidPn, m.key.participant || '', numeroReal].join(' ');
      const esAdmin = todosIds.includes('63604338') || todosIds.includes('59163604338');
      const adminPn = '59163604338@s.whatsapp.net';
      // Guardamos el JID real del admin para mandarle mensajes a su LID, no solo a su PN
      const adminJidReal = esAdmin ? jidLid : adminPn;
      const esGrupo = jidLid.endsWith('@g.us');
      const nombre = m.pushName || 'Usuario';

      // === COMANDOS DE ADMIN VAN PRIMERO, ANTES QUE TODO ===
      if(!esGrupo && esAdmin && t === '!limpiar') {
        console.log('LIMPIANDO POOL por pedido de admin');
        for(let g of gruposPool) {
          try {
            const meta = await sock.groupMetadata(g.id);
            for(let p of meta.participants.map(x => x.id)) {
              if(!p.includes('67890700')) {
                try { await sock.groupParticipantsUpdate(g.id, [p], 'remove'); } catch(e) {}
              }
            }
            try { await sock.groupUpdateSubject(g.id, `Ticket - Disponible`); } catch(e) {}
            g.ocupado = false; g.ticketId = null;
          } catch(e) {}
        }
        tickets = {}; contador = 1;
        await sock.sendMessage(jidLid, { text: `✅ Pool limpiado. Los ${gruposPool.length} grupos están libres de nuevo.` });
        return;
      }
      if(!esGrupo && esAdmin && t === '!pool') {
        const libres = gruposPool.filter(g => !g.ocupado).length;
        await sock.sendMessage(jidLid, { text: `📊 POOL: ${libres}/${gruposPool.length} grupos libres.\nOcupados: ${gruposPool.length - libres}` });
        return;
      }
      if(!esGrupo && esAdmin && t === 'soy admin') {
        await sock.sendMessage(jidLid, { text: `✅ Si, ya te reconozco como admin. Tu ID es: ${jidLid}` });
        return;
      }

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

      if(!esGrupo && esAdmin && t === '1') {
        let ultimo = null;
        for(let id in tickets) { if(tickets[id].pendienteAdmin) ultimo = tickets[id]; }
        if(ultimo) {
          ultimo.pendienteAdmin = false;
          await meterAdminAlGrupo(sock, ultimo.grupoId, ultimo, adminPn, jidLid);
          return;
        }
      }

      if(!esGrupo && !esAdmin) {
        if(t === '1' || t === 'si' || t === 'sí' || t === 'quiero') { await crearTicket(sock, jidLid, jidPn, nombre, numeroReal, adminPn, adminJidReal); return; }
        if(t === '2' || t === 'no') { await sock.sendMessage(jidLid, { text: `Dale, tranquilo. Si en algún momento necesitas, dimelo aquí 👇\n\nResponde *3* cuando necesites un delivery 🛵` }); return; }
        if(t === '3') { await enviarPreguntaDelivery(sock, jidLid); return; }
        if(t === 'hola' || t === 'buenas' || t === 'buenos dias' || t === 'buenas tardes' || t === 'buenas noches' || t === 'holaa') { await enviarPreguntaDelivery(sock, jidLid); return; }
        if(t === 'ticket' || t === 'tichet' || t === '!ticket') { await crearTicket(sock, jidLid, jidPn, nombre, numeroReal, adminPn, adminJidReal); return; }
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
