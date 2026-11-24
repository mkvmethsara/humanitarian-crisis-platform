import { useState } from 'react';
import axiosClient from '../api/axiosClient';
import { useI18n } from '../context/I18nContext';
import '../context/useTheme';

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

interface AiSupportResponse {
  reply: string;
  language: string;
  source: 'gemini' | 'offline';
  immediateSteps: string[];
  emergencyReminder: string;
}

export default function AiSupportDrawer() {
  const { language, t } = useI18n();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sending, setSending] = useState(false);

  const sendMessage = async (prompt: string) => {
    const text = prompt.trim();
    if (!text || sending) return;

    setSending(true);
    setMessages((current) => [...current, { role: 'user', text }]);
    setMessage('');

    try {
      const response = await axiosClient.post<AiSupportResponse>('/ai/support', {
        message: text,
        language,
      });
      setMessages((current) => [
        ...current,
        { role: 'assistant', text: response.data.reply || response.data.emergencyReminder },
      ]);
    } catch {
      const fallback = language === 'si'
        ? 'ආරක්ෂිත ස්ථානයකට යන්න සහ 119 හෝ 1990 වෙත අමතන්න.'
        : language === 'ta'
          ? 'பாதுகாப்பான இடத்திற்கு சென்று 119 அல்லது 1990 அழைக்கவும்.'
          : 'Move to a safe location and call 119 or 1990 if life is in danger.';
      setMessages((current) => [...current, { role: 'assistant', text: fallback }]);
    } finally {
      setSending(false);
    }
  };

  const quickActions = [t('floodPrompt'), t('shelterPrompt'), t('firstAidPrompt')];

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-[900] flex min-h-[48px] items-center gap-2 rounded-full bg-slate-900 px-5 text-sm font-semibold text-white shadow-lg transition hover:bg-slate-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-slate-900/20"
          aria-haspopup="dialog"
          aria-expanded="false"
        >
          <span className="h-2 w-2 rounded-full bg-teal-400" aria-hidden="true" />
          {t('aiAssistant')}
        </button>
      )}

      {open && (
        <aside
          role="dialog"
          aria-modal="true"
          aria-label={t('aiTitle')}
          className="fixed bottom-0 right-0 z-[950] flex h-[min(640px,92vh)] w-full max-w-md flex-col border-l border-slate-200 bg-white text-slate-900 shadow-2xl sm:bottom-5 sm:right-5 sm:h-[600px] sm:rounded-2xl sm:border"
        >
          <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-700">Citizen Portal</p>
              <h2 className="text-lg font-bold text-slate-900">{t('aiTitle')}</h2>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t('close')}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-lg font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
            >
              ×
            </button>
          </header>

          <div className="flex flex-wrap gap-2 border-b border-slate-100 bg-slate-50/70 p-3">
            {quickActions.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => sendMessage(prompt)}
                disabled={sending}
                className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-teal-600 hover:text-teal-700 disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
            {messages.length === 0 && (
              <p className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-sm leading-relaxed text-amber-950">
                {t('emergencyNotice')}
              </p>
            )}
            {messages.map((chatMessage, index) => (
              <div
                key={`${chatMessage.role}-${index}`}
                className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                  chatMessage.role === 'user'
                    ? 'ml-auto bg-slate-900 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-800'
                }`}
              >
                {chatMessage.text}
              </div>
            ))}
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              sendMessage(message);
            }}
            className="flex gap-2 border-t border-slate-200 bg-white p-3"
          >
            <input
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder={t('aiPlaceholder')}
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            />
            <button
              type="submit"
              disabled={sending || !message.trim()}
              className="min-h-[44px] rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-40"
            >
              {t('send')}
            </button>
          </form>
        </aside>
      )}
    </>
  );
}