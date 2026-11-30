import React, { useState } from 'react';
import { Bot, Send, X, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface Message {
  role: 'user' | 'assistant';
  text: string;
  model?: string;
}

const SUGGESTED_PROMPTS = [
  'What is the status of my latest drainage reports?',
  'How does DrainWatch AI calculate priority scores?',
  'What safety steps should I follow near a flooded drain?',
  'How do I capture a photo that AI can analyze accurately?',
];

export const AIAssistantDrawer: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const { apiFetch } = useAuth();
  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'assistant',
      text: 'Hello. I can explain how to submit drainage reports, interpret preliminary AI confidence scores, check your verified report statuses, and share drainage safety guidance.',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  if (!open) return null;

  const sendMessage = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || sending) return;

    setMessages((prev) => [...prev, { role: 'user', text: clean }]);
    setInput('');
    setSending(true);

    try {
      const data = await apiFetch<{ reply: string; model: string }>('/api/ai/assistant', {
        method: 'POST',
        body: JSON.stringify({ message: clean }),
      });
      setMessages((prev) => [...prev, { role: 'assistant', text: data.reply, model: data.model }]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Unable to reach assistant service right now.',
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="DrainWatch Report Assistant"
        onClick={(e) => e.stopPropagation()}
        className="flex h-[100dvh] w-full sm:max-w-md flex-col border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 sm:px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-cyan-500/10 text-cyan-600 dark:text-cyan-400">
              <Bot className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                DrainWatch Report Assistant
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Grounded in verified database records
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assistant"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.map((m, idx) => (
            <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-cyan-600 text-white'
                    : 'border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200'
                }`}
              >
                <p className="whitespace-pre-wrap">{m.text}</p>
                {m.model && (
                  <p className="mt-1.5 text-[11px] text-slate-400 dark:text-slate-500 font-mono">
                    Source: {m.model}
                  </p>
                )}
              </div>
            </div>
          ))}
          {sending && (
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-cyan-500" />
              Checking verified records...
            </div>
          )}
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTED_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => sendMessage(prompt)}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-2.5 py-1 text-left text-xs text-slate-700 dark:text-slate-300 hover:border-cyan-500/40 transition-colors"
              >
                {prompt}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about reports, AI scoring, or safety..."
              className="flex-1 min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3.5 py-2 text-base sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-cyan-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send message"
              className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg bg-cyan-600 text-white hover:bg-cyan-500 disabled:opacity-50 transition-colors"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
