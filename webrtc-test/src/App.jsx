import { useEffect, useRef, useState } from 'react';
import io from 'socket.io-client';

// CONEXÃO COM O SERVIDOR DE SINALIZAÇÃO NO RENDER
const socket = io('https://webrtc-signaling-server.onrender.com', {
  transports: ['websocket'],
  upgrade: false
});

export default function App() {
  const [inCall, setInCall] = useState(false);
  const [devices, setDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [status, setStatus] = useState({ type: 'info', msg: 'Inicializando sistema...' });

  const localVideo = useRef();
  const remoteVideo = useRef();
  const pc = useRef(new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
  }));

  // 1. MAPEAMENTO DE HARDWARE (CÂMERAS)
  useEffect(() => {
    async function setupDevices() {
      try {
        // Solicita permissão inicial para o navegador liberar os nomes das câmeras
        const initialStream = await navigator.mediaDevices.getUserMedia({ video: true });
        initialStream.getTracks().forEach(track => track.stop()); // Para a câmera após listar

        const allDevices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = allDevices.filter(device => device.kind === 'videoinput');
        
        setDevices(videoInputs);
        if (videoInputs.length > 0) {
          // Se houver mais de uma, tentamos pegar a última (geralmente a USB/Endoscópica)
          setSelectedDeviceId(videoInputs[videoInputs.length - 1].deviceId);
        }
        setStatus({ type: 'success', msg: 'Hardware pronto para conexão.' });
      } catch (err) {
        setStatus({ type: 'error', msg: 'Erro ao acessar câmeras. Verifique as permissões.' });
      }
    }

    setupDevices();

    // 2. LÓGICA DE SINALIZAÇÃO WEBRTC
    socket.on('user-joined', async () => {
      const offer = await pc.current.createOffer();
      await pc.current.setLocalDescription(offer);
      socket.emit('signal', { to: 'sala-1', signal: { sdp: offer } });
    });

    socket.on('signal', async (data) => {
      if (data.signal.sdp) {
        await pc.current.setRemoteDescription(new RTCSessionDescription(data.signal.sdp));
        if (data.signal.sdp.type === 'offer') {
          const answer = await pc.current.createAnswer();
          await pc.current.setLocalDescription(answer);
          socket.emit('signal', { to: 'sala-1', signal: { sdp: answer } });
        }
      } else if (data.signal.candidate) {
        await pc.current.addIceCandidate(new RTCIceCandidate(data.signal.candidate));
      }
    });

    pc.current.onicecandidate = (e) => {
      if (e.candidate) socket.emit('signal', { to: 'sala-1', signal: { candidate: e.candidate } });
    };

    pc.current.ontrack = (e) => {
      if (remoteVideo.current) remoteVideo.current.srcObject = e.streams[0];
    };

    return () => socket.off();
  }, []);

  // 3. INICIAR TRANSMISSÃO COM A CÂMERA SELECIONADA
  const startCall = async () => {
    setStatus({ type: 'info', msg: 'Estabelecendo conexão P2P...' });
    try {
      const constraints = {
        video: {
          deviceId: selectedDeviceId ? { exact: selectedDeviceId } : undefined,
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false // Desativado para focar na inspeção visual industrial
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      localVideo.current.srcObject = stream;
      stream.getTracks().forEach(track => pc.current.addTrack(track, stream));
      
      socket.emit('join-room', 'sala-1');
      setInCall(true);
      setStatus({ type: 'success', msg: 'Transmissão ativa!' });
    } catch (err) {
      console.error(err);
      setStatus({ type: 'error', msg: 'Falha ao capturar vídeo. Tente outra câmera.' });
    }
  };

  return (
    <div className="min-h-screen bg-[#0f172a] text-slate-200 font-sans p-4">
      <main className="container mx-auto max-w-6xl flex flex-col items-center">
        
        <header className="mb-8 text-center mt-6">
          <h1 className="text-4xl font-black text-white mb-2">
            Digital <span className="text-blue-500">Connect</span> BRIDGE
          </h1>
          <p className="text-slate-400 text-sm italic">Inspeção Industrial Remota via WebRTC</p>
        </header>

        {/* PAINEL DE CONTROLE / SELETOR */}
        {!inCall && (
          <div className="bg-slate-900/80 p-6 rounded-2xl border border-white/10 mb-8 w-full max-w-md shadow-2xl">
            <label className="block text-[10px] font-bold text-blue-400 uppercase tracking-widest mb-2">Selecione a Câmera</label>
            <select 
              className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-sm outline-none focus:border-blue-500 mb-4"
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
            >
              {devices.map((device, index) => (
                <option key={device.deviceId} value={device.deviceId} className="bg-slate-900">
                  {device.label || `Câmera ${index + 1}`}
                </option>
              ))}
            </select>
            
            <button 
              onClick={startCall}
              className="w-full bg-blue-600 hover:bg-blue-500 py-4 rounded-xl font-bold transition-all active:scale-95"
            >
              ATIVAR GATEWAY
            </button>
            <p className={`mt-3 text-center text-[10px] font-mono ${status.type === 'error' ? 'text-rose-400' : 'text-emerald-400'}`}>
              {status.msg}
            </p>
          </div>
        )}

        {/* GRID DE VÍDEO LADO A LADO */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 w-full">
          {/* VISUALIZAÇÃO FONTE (J7) */}
          <div className="bg-black rounded-3xl border border-white/10 overflow-hidden aspect-video relative shadow-2xl">
            <video ref={localVideo} autoPlay playsInline muted className="w-full h-full object-contain" />
            <div className="absolute bottom-4 left-4 flex items-center gap-2">
               <div className="w-2 h-2 bg-blue-500 rounded-full animate-pulse"></div>
               <span className="text-[10px] font-bold bg-black/50 px-2 py-1 rounded">FONTE LOCAL</span>
            </div>
          </div>

          {/* MONITOR REMOTO (QUALQUER DISPOSITIVO) */}
          <div className="bg-black rounded-3xl border border-white/10 overflow-hidden aspect-video relative shadow-2xl">
            <video ref={remoteVideo} autoPlay playsInline className="w-full h-full object-contain" />
            <div className="absolute bottom-4 left-4 flex items-center gap-2">
               <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse"></div>
               <span className="text-[10px] font-bold bg-black/50 px-2 py-1 rounded">MONITOR REMOTO (CLOUD)</span>
            </div>
          </div>
        </div>

        {inCall && (
           <button 
             onClick={() => window.location.reload()} 
             className="mt-8 text-slate-500 text-xs hover:text-rose-400 underline transition-colors"
           >
             Encerrar Sessão e Trocar Hardware
           </button>
        )}

        <footer className="mt-auto pt-12 pb-6 text-slate-600 text-[10px] uppercase tracking-widest">
          Consultoria Lean • Automação Digital • SENAI Sergipe
        </footer>
      </main>
    </div>
  );
}