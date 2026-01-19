
import React, { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { GoogleGenAI, Chat, GenerateContentResponse } from "@google/genai";

// Initialize Gemini AI
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

// Types
type Role = 'user' | 'model';

interface Message {
  id: string;
  role: Role;
  text: string;
  isStreaming?: boolean;
}

const App = () => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isAudioEnabled, setIsAudioEnabled] = useState(true);
  
  const chatSessionRef = useRef<Chat | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const nextAudioTimeRef = useRef<number>(0);

  useEffect(() => {
    try {
      chatSessionRef.current = ai.chats.create({
        model: 'gemini-3-flash-preview',
        config: {
          systemInstruction: 'Odpovídej pouze na to, na co se uživatel ptá. Buď maximálně stručný a věcný. Nepoužívej žádné úvodní ani závěrečné zdvořilostní fráze. Automaticky rozpoznej jazyk uživatele (čeština, angličtina, němčina, ukrajinština) a odpovídej ve stejném jazyce. Pokud uživatel píše ukrajinsky, odpovídej v azbuce.',
        },
      });
      
      setMessages([
        {
          id: 'init-1',
          role: 'model',
          text: 'System ready.'
        }
      ]);
    } catch (e) {
      console.error("Failed to initialize chat", e);
      setError("API KEY ERROR");
    }
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Audio synthesis logic
  const initAudio = () => {
    if (!audioCtxRef.current) {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass) {
        audioCtxRef.current = new AudioContextClass();
      }
    }
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume();
    }
  };

  const playTextSound = (text: string) => {
    if (!isAudioEnabled || !audioCtxRef.current) return;

    const ctx = audioCtxRef.current;
    
    // Voice parameters
    const soundDuration = 0.08; 
    const letterGap = 0.01;     
    const spacePause = 0.1;     

    for (const char of text) {
      const startTime = Math.max(ctx.currentTime, nextAudioTimeRef.current);

      if (char === ' ' || char === '\n' || char === '\t') {
        nextAudioTimeRef.current = startTime + spacePause;
        continue;
      }
      
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();

      osc.type = Math.random() > 0.5 ? 'square' : 'sawtooth';
      
      filter.type = 'bandpass';
      
      const rand = Math.random();
      let baseFreq;
      
      if (rand < 0.2) {
        baseFreq = 60 + (Math.random() * 90);
      } else if (rand < 0.8) {
        baseFreq = 200 + (Math.random() * 800);
      } else {
        baseFreq = 1200 + (Math.random() * 1800);
      }
      
      filter.frequency.value = baseFreq; 
      filter.Q.value = 1 + (Math.random() * 10); 

      osc.frequency.setValueAtTime(baseFreq, startTime);
      const dropMultiplier = baseFreq > 1000 ? 0.5 : 0.9;
      osc.frequency.exponentialRampToValueAtTime(baseFreq * dropMultiplier, startTime + soundDuration);

      let volume = 0.05;
      if (baseFreq > 1500) volume = 0.02;
      if (baseFreq < 150) volume = 0.12;

      gain.gain.setValueAtTime(0, startTime);
      gain.gain.linearRampToValueAtTime(volume, startTime + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + soundDuration); 

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(startTime);
      osc.stop(startTime + soundDuration);

      nextAudioTimeRef.current = startTime + soundDuration + letterGap;
    }
  };

  const toggleAudio = () => {
    const newState = !isAudioEnabled;
    setIsAudioEnabled(newState);
    if (newState) initAudio();
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    initAudio();

    if (!inputValue.trim() || isLoading || !chatSessionRef.current) return;

    const userMessageText = inputValue.trim();
    setInputValue('');
    setError(null);

    const userMsg: Message = {
      id: Date.now().toString(),
      role: 'user',
      text: userMessageText
    };

    setMessages(prev => [...prev, userMsg]);
    setIsLoading(true);

    if (audioCtxRef.current) nextAudioTimeRef.current = audioCtxRef.current.currentTime;

    try {
      const modelMsgId = (Date.now() + 1).toString();
      setMessages(prev => [...prev, { id: modelMsgId, role: 'model', text: '', isStreaming: true }]);

      const result = await chatSessionRef.current.sendMessageStream({ message: userMessageText });
      
      let fullText = '';
      for await (const chunk of result) {
        const c = chunk as GenerateContentResponse;
        const textChunk = c.text || '';
        if (textChunk.length > 0) playTextSound(textChunk);
        fullText += textChunk;
        setMessages(prev => prev.map(msg => msg.id === modelMsgId ? { ...msg, text: fullText } : msg));
      }
      setMessages(prev => prev.map(msg => msg.id === modelMsgId ? { ...msg, isStreaming: false } : msg));
    } catch (err) {
      setError("CONNECTION LOST");
      setMessages(prev => prev.filter(msg => !msg.isStreaming));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div style={styles.windowContainer} className="main-window">
      
      {/* 1. Header Bar (Orange) */}
      <div style={styles.titleBar}>
        <div style={styles.titleText}>MEET THE AI</div>
        <div style={styles.windowControls}>
          <div style={styles.controlBtn}>_</div>
          <div style={styles.controlBtn}>□</div>
          <div style={styles.controlBtn}>X</div>
        </div>
      </div>

      {/* 2. Stats/Info Bar */}
      <div style={styles.statsBar}>
        <div style={styles.nameBox}>
          gemini-3-flash
        </div>
        <div style={styles.levelBox}>
          STATUS
        </div>
        <div style={styles.iconBox}>
          <div style={{
            ...styles.statusDot,
            backgroundColor: isLoading ? C.GREEN_BG : C.ORANGE,
            opacity: isLoading ? 1 : 0.5,
            animation: isLoading ? 'blink 0.2s infinite' : 'blink 2s infinite'
          }} />
        </div>
        <div style={styles.audioBox} onClick={toggleAudio}>
           {isAudioEnabled ? '♫' : '✕'}
        </div>
      </div>

      {/* 3. Chat Area */}
      <div style={styles.chatArea}>
        {messages.map((msg) => (
          <div 
            key={msg.id} 
            style={{
              ...styles.messageRow,
              justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start'
            }}
          >
            <div style={{
              ...styles.bubble,
              ...(msg.role === 'user' ? styles.userBubble : styles.modelBubble),
            }}>
              {msg.text}
              {msg.isStreaming && <span style={styles.cursor}>_</span>}
            </div>
          </div>
        ))}
        {error && <div style={styles.errorBanner}>{error}</div>}
        <div ref={messagesEndRef} />
      </div>

      {/* 4. Input Area */}
      <form onSubmit={handleSendMessage} style={styles.inputArea}>
        <input
          style={styles.input}
          type="text"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder="Type here..."
          disabled={isLoading}
          autoFocus
        />
        <button 
          type="submit" 
          style={{
            ...styles.button,
            opacity: (!inputValue.trim() || isLoading) ? 0.8 : 1,
          }}
          disabled={!inputValue.trim() || isLoading}
        >
          SEND
        </button>
      </form>
    </div>
  );
};

// Colors from 'Meet The Artist' Screenshot
const C = {
  ORANGE: '#F26539',
  BEIGE_BG: '#EADBC3',     
  BEIGE_LIGHT: '#F5EBD4',  
  BLACK: '#15131C',
  WHITE: '#FFFFFF',
  GREEN_BG: '#2E8B6E',     
  SHADOW: 'rgba(0,0,0,0.2)'
};

const BORDER = `3px solid ${C.BLACK}`;

const styles: Record<string, React.CSSProperties> = {
  windowContainer: {
    display: 'flex',
    flexDirection: 'column',
    width: '100%',
    maxWidth: '600px',
    height: '90vh',
    backgroundColor: C.BEIGE_BG,
    border: BORDER,
    position: 'relative',
    overflow: 'hidden',
  },
  // --- Header ---
  titleBar: {
    height: '40px',
    backgroundColor: C.ORANGE,
    borderBottom: BORDER,
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '0 8px',
  },
  titleText: {
    color: C.WHITE,
    fontWeight: 'bold',
    fontSize: '20px',
    textShadow: `2px 2px 0px ${C.BLACK}`,
    letterSpacing: '1px',
    textTransform: 'uppercase',
  },
  windowControls: {
    display: 'flex',
    gap: '4px',
  },
  controlBtn: {
    width: '20px',
    height: '20px',
    backgroundColor: C.BEIGE_BG,
    border: `2px solid ${C.BLACK}`,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '14px',
    fontWeight: 'bold',
    cursor: 'pointer',
    lineHeight: 1,
  },
  // --- Stats Bar ---
  statsBar: {
    display: 'flex',
    padding: '8px',
    gap: '6px',
    borderBottom: BORDER,
    backgroundColor: C.BEIGE_BG,
  },
  nameBox: {
    flex: 2,
    border: `2px solid ${C.BLACK}`,
    backgroundColor: C.BEIGE_LIGHT,
    padding: '4px 8px',
    fontSize: '16px',
    display: 'flex',
    alignItems: 'center',
    overflow: 'hidden',
    whiteSpace: 'nowrap',
    textOverflow: 'ellipsis',
  },
  levelBox: {
    flex: 1,
    border: `2px solid ${C.BLACK}`,
    backgroundColor: C.BEIGE_LIGHT,
    padding: '4px 8px',
    fontSize: '16px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBox: {
    width: '36px',
    border: `2px solid ${C.BLACK}`,
    backgroundColor: C.BEIGE_LIGHT,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  audioBox: {
    width: '36px',
    border: `2px solid ${C.BLACK}`,
    backgroundColor: C.ORANGE,
    color: C.BLACK,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    fontWeight: 'bold',
  },
  statusDot: {
    width: '12px',
    height: '12px',
    backgroundColor: C.ORANGE,
    borderRadius: '50%', 
    border: `1px solid ${C.BLACK}`,
  },
  // --- Chat ---
  chatArea: {
    flex: 1,
    padding: '16px',
    overflowY: 'auto',
    backgroundColor: C.BEIGE_LIGHT,
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  },
  messageRow: {
    display: 'flex',
    width: '100%',
  },
  bubble: {
    maxWidth: '85%',
    padding: '12px',
    border: `2px solid ${C.BLACK}`,
    fontSize: '18px',
    lineHeight: '1.4',
    position: 'relative',
    boxShadow: `4px 4px 0px rgba(0,0,0,0.1)`,
  },
  userBubble: {
    backgroundColor: C.ORANGE,
    color: C.BLACK,
  },
  modelBubble: {
    backgroundColor: C.BEIGE_BG, 
    color: C.BLACK,
  },
  cursor: {
    display: 'inline-block',
    width: '10px',
    height: '1.2em',
    backgroundColor: C.BLACK,
    marginLeft: '4px',
    verticalAlign: 'bottom',
    animation: 'blink 1s step-end infinite',
  },
  // --- Input ---
  inputArea: {
    padding: '12px',
    backgroundColor: C.BEIGE_BG,
    borderTop: BORDER,
    display: 'flex',
    gap: '8px',
  },
  input: {
    flex: 1,
    minWidth: 0,
    padding: '12px',
    border: `2px solid ${C.BLACK}`,
    backgroundColor: C.WHITE,
    fontFamily: "'Pixelify Sans', sans-serif",
    fontSize: '18px',
    outline: 'none',
    color: C.BLACK,
  },
  button: {
    padding: '0 10px',
    backgroundColor: C.ORANGE,
    border: `2px solid ${C.BLACK}`,
    color: C.BLACK,
    fontFamily: "'Pixelify Sans', sans-serif",
    fontSize: '18px',
    fontWeight: 'bold',
    cursor: 'pointer',
    boxShadow: `2px 2px 0px ${C.BLACK}`,
  },
  errorBanner: {
    backgroundColor: '#FFcccc',
    border: `2px dashed red`,
    color: 'red',
    padding: '8px',
    textAlign: 'center',
    fontSize: '14px',
  }
};

const root = createRoot(document.getElementById('root')!);
root.render(<App />);
