const { default: makeWASocket, useMultiFileAuthState } = require('@whiskeysockets/baileys');
const pino = require('pino');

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
      const grupoId = m.key.remoteJid;
      if(texto.startsWith('!ticket')) {
        const nombre = m.pushName || 'Usuario';
        const numeroCliente = m.key.remoteJid.split('@')[0];
        const idTicket = Math.floor(Math.random()*1000);
        const admin = '59163604338@s.whatsapp.net';
        const usuario = m.key.remoteJid;
        const grupo = await sock.groupCreate(`Ticket #${idTicket} - ${nombre}`, [usuario]);
        await sock.sendMessage(grupo.id, { text: `Hola ${nombre}, tu ticket #${idTicket} fue creado. Un admin te atendera en un momento. Escribe !cerrar para cerrar.` });
        const invite = await sock.groupInviteCode(grupo.id);
        const link = 'https://chat.whatsapp.com/' + invite;
        await sock.sendMessage(admin, { text: `🚨 NUEVO TICKET #${idTicket}\nCliente: ${nombre} (${numeroCliente})\nEntra al grupo con este link:\n${link}` });
        await sock.sendMessage(grupoId, { text: `Listo ${nombre}, revisa tus grupos, te cree tu ticket. Un admin ya fue avisado.` });
      }
      if(texto === '!cerrar') {
        await sock.sendMessage(grupoId, { text: 'Ticket cerrado. Gracias!' });
        setTimeout(async () => { await sock.groupLeave(grupoId); }, 5000);
      }
    } catch(e) {
      console.log('Error en mensaje: ' + e.message);
    }
  });
}
start();
setInterval(()=>{}, 10000);
