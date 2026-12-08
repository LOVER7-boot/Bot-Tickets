const { default: makeWASocket, useMultiFileAuthState } = require('@whiskeysockets/baileys');
const pino = require('pino');
let tickets = {};
let contador = 1;

// === POOL DE 10 GRUPOS ===
// El BOT los va a detectar solo cuando se conecte, no tienes que pegar IDs.
// Solo tienen que tener en el nombre "Ticket" y estar vacios.
// Si quieres, aqui puedes poner los IDs despues, pero no es necesario.
let gruposPool = []; // [{id: '1202...@g.us', ocupado: false, ticketId: null}]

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

// Busca un grupo libre del pool
function obtenerGrupoLibre() {
  return gruposPool.find(g => !g.ocupado);
}

async function liberarGrupo(sock, grupoId, ticketId) {
  try {
    // Saca a todos menos al BOT
    const meta = await sock.groupMetadata(grupoId);
    for(let p of meta.participants.map(x => x.id)) {
      if(!p.includes('67890700')) {
        try { await sock.groupParticipantsUpdate(grupoId, [p], 'remove'); } catch(e) {}
      }
    }
    // Le vuelve a poner nombre de Disponible
    try { await sock.groupUpdateSubject(grupoId, `Ticket - Disponible`); } catch(e) {}
    // Lo marca libre
    const g = gruposPool.find(x => x.id === grupoId);
    if(g) { g.ocupado = false; g.ticketId = null; }
    delete tickets[ticketId];
    console.log('Grupo liberado:', grupoId);
  } catch(e) { console.log('Error liberando:', e.message); }
}

async function cerrarTicketDefinitivo(sock, grupoId, idTicket, adminPn) {
  try {
    await sock.sendMessage(grupoId, { text: `✅ Ticket #${idTicket} cerrado. Gracias por tu pedido! El grupo se cerrará en 3 segundos.` });
    setTimeout(async () => {
      await liberarGrupo(sock, grupoId, idTicket);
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

// === CREAR TICKET USANDO POOL, NO CREA GRUPO NUEVO ===
async function crearTicket(sock, jidLid, jidPn, nombre, numeroReal, adminPn) {
  // Si ya tiene ticket abierto, no crea otro
  for(let id in tickets) {
    if(tickets[id].jid === jidLid && tickets[id].grupoId) {
      await sock.sendMessage(jidLid, { text: `Ya tienes un ticket abierto #${id}. Revisa tus grupos.` });
      try {
        const code = await sock.groupInviteCode(tickets[id].grupoId);
        await sock.sendMessage(jidLid, { text: `Entra aquí:\nhttps://chat.whatsapp.com/${code}` });
      } catch(e) {}
      return;
    }
  }

  const grupoLibre = obtenerGrupoLibre();
  if(!grupoLibre) {
    await sock.sendMessage(jidLid, { text: `Estamos llenos ahora mismo, hay 10 pedidos en curso. Espera unos minutos y escribe !ticket de nuevo 🙏` });
    await sock.sendMessage(adminPn, { text: `⚠️ Un cliente ${nombre} quiso abrir ticket pero los 10 grupos están ocupados.` });
    return;
  }

  const idTicket = contador++;
  const grupoId = grupoLibre.id;
  grupoLibre.ocupado = true;
  grupoLibre.ticketId = idTicket;

  tickets[idTicket] = { id: idTicket, jid: jidLid, jidPn: jidPn, nombre: nombre, numero: numeroReal, grupoId: grupoId, pendienteAdmin: true };

  try { await sock.groupUpdateSubject(grupoId, `Ticket #${idTicket} - ${nombre}`); } catch(e) {}

  // Intenta meter al cliente al grupo del pool
  let clienteDentro = false;
  try {
    await sock.groupParticipantsUpdate(grupoId, [jidPn], 'add');
    clienteDentro = true;
  } catch(e) {
    console.log('No pude meter al cliente, le mando link:', e.message);
  }

  try {
    const code = await sock.groupInviteCode(grupoId);
    const link = `https://chat.whatsapp.com/${code}`;
    if(clienteDentro) {
      await sock.sendMessage(jidLid, { text: `Listo ${nombre}, tu ticket #${idTicket} fue creado. Revisa tus grupos, ve pensando en tu pedido mientras llega el que te atendera.` });
    } else {
      await sock.sendMessage(jidLid, { text: `Listo ${nombre}, tu ticket #${idTicket} fue creado.\n\nEntra al grupo con este link 👇\n${link}` });
    }
    await sock.sendMessage(grupoId, { text: `Hola ${nombre}, tu ticket #${idTicket} fue creado.\n\nVe pensando en tu pedido mientras llega el que te atendera.` });
  } catch(e) {}

  await sock.sendMessage(adminPn, { text: `🚨 NUEVO TICKET #${idTicket}\nCliente: ${nombre}\nNumero: ${numeroReal}\nMotivo: Quiere hacer un pedido de DELIVERY.\n\n¿Quieres atenderlo?\nResponde *1* para Agarrar pedido - ${nombre}\nO escribe !responder ${idTicket}` });
}

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState('auth');
  const sock = makeWASocket({ logger: pino({level:'silent'}), auth: state, printQRInTerminal: false });
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', async (u) => {
    if(u.connection === 'open') {
      console.log('CONECTADO!');
      // === DETECTA LOS 10 GRUPOS DEL POOL AL CONECTARSE ===
      try {
        const grupos = await sock.groupFetchAllParticipating();
        gruposPool = [];
        for(let id in grupos) {
          const g = grupos[id];
          // Solo agarra los que se llaman Ticket
          if(g.subject && g.subject.toLowerCase().includes('ticket')) {
            // Si tiene mas de 1 persona (solo BOT), lo marca ocupado, si no libre
            const soloBot = g.participants.length <= 1;
            gruposPool.push({ id: id, ocupado: !soloBot, ticketId: null });
            console.log('POOL detectado:', g.subject, id, soloBot ? 'LIBRE' : 'OCUPADO');
          }
        }
        console.log('Total grupos en pool:', gruposPool.length);
      } catch(e) { console.log('Error detectando pool:', e.message); }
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
        if(t === '1' || t === 'si' || t === 'sí' || t === 'quiero') {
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
        if(t === 'ticket' || t === 'tichet' || t === '!ticket') {
          await crearTicket(sock, jidLid, jidPn, nombre, numeroReal, adminPn);
          return;
        }
      }

      if(texto.startsWith('!responder') && esAdmin && !esGrupo) {
        const id = texto.trim().split(' ')[1];
        const ticket = tickets[id];
        if(!ticket || !ticket.grupoId) { await sock.sendMessage(jidLid, { text: `No encontre el ticket #${id}.` }); return; }
        ticket.pendienteAdmin = false;
        await meterAdminAlGrupo(sock, ticket.grupoId, ticket, adminPn, jidLid);
      }
      // Comando para ver cuantos grupos libres hay
      if(t === '!pool' && esAdmin && !esGrupo) {
        const libres = gruposPool.filter(g => !g.ocupado).length;
        await sock.sendMessage(jidLid, { text: `📊 POOL: ${libres}/${gruposPool.length} grupos libres.\nOcupados: ${gruposPool.length - libres}` });
      }
    } catch(e) { console.log('Error: ' + e.message); }
  });
}
start();
setInterval(()=>{}, 10000);
