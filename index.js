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
    const m = messages[0];
    if(!m.message || m.key.fromMe) return;
    const texto = m.message.conversation || m.message.extendedTextMessage?.text || '';
    const grupoId = m.key.remoteJid;
    if(texto.startsWith('!ticket')) {
      const nombre = m.pushName || 'Usuario';
      const idTicket = Math.floor(Math.random()*1000);
      const admin = '59175144764@s.whatsapp.net';
      const grupo = await sock.groupCreate([m.key.participant, admin], `Ticket #${idTicket} - ${nombre}`);
      await sock.sendMessage(grupo.id, { text: `Hola, tu ticket #${idTicket} fue creado. Un admin te atendera. Escribe !cerrar para cerrar.` });
      await sock.sendMessage(grupoId, { text: `Listo ${nombre}, revisa tus grupos, te cree tu ticket.` });
    }
    if(texto === '!cerrar') {
      await sock.sendMessage(grupoId, { text: 'Ticket cerrado. Gracias!' });
      setTimeout(async () => { await sock.groupLeave(grupoId); }, 5000);
    }
  });
}
start();

// Para que Railway no lo apague
setInterval(()=>{}, 10000);
