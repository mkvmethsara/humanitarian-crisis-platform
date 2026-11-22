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
          className="fixed bottom-5 right-5 z-[900] min-h-[56px] rounded-full bg-[#0f4a66] px-5 text-base font-extrabold text-white shadow-xl hover:bg-[#0c3d55] focus:outline-none focus-visible:ring-4 focus-visible:ring-[#0f4a66]/40"
          aria-haspopup="dialog"
          aria-expanded="false"
        >
          {t('aiAssistant')}
        </button>
      )}

      {open && (
        <aside
          role="dialog"
          aria-modal="true"
          aria-label={t('aiTitle')}
          className="fixed bottom-0 right-0 z-[950] flex h-[min(680px,92vh)] w-full max-w-md flex-col border-l-2 border-[var(--line)] bg-[var(--surface)] shadow-2xl sm:bottom-5 sm:right-5 sm:h-[620px] sm:rounded-2xl sm:border-2"
        >
          <header className="flex items-center justify-between border-b border-[var(--line)] px-4 py-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#0f4a66]">Citizen Portal</p>
              <h2 className="text-xl font-extrabold text-[var(--tx-head)]">{t('aiTitle')}</h2>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t('close')}
              className="min-h-[44px] min-w-[44px] rounded-lg border border-[var(--line-btn)] text-xl font-bold text-[var(--tx-head)]"
            >
              ×
            </button>
          </header>

          <div className="flex flex-wrap gap-2 border-b border-[var(--line)] p-3">
            {quickActions.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => sendMessage(prompt)}
                disabled={sending}
                className="rounded-full border border-[#0f4a66] px-3 py-2 text-sm font-bold text-[#0f4a66] hover:bg-slate-100 disabled:opacity-60"
              >
                {prompt}
              </button>
            ))}
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
            {messages.length === 0 && (
              <p className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-4 text-sm text-[var(--tx-body)]">
                {t('emergencyNotice')}
              </p>
            )}
            {messages.map((chatMessage, index) => (
              <div
                key={`${chatMessage.role}-${index}`}
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  chatMessage.role === 'user'
                    ? 'ml-auto bg-[#0f4a66] text-white'
                    : 'bg-[var(--surface-2)] text-[var(--tx-body)]'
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
            className="flex gap-2 border-t border-[var(--line)] p-3"
          >
            <input
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder={t('aiPlaceholder')}
              className="min-h-[48px] min-w-0 flex-1 rounded-xl border-2 border-slate-400 bg-[var(--surface)] px-3 text-[var(--tx-head)]"
            />
            <button
              type="submit"
              disabled={sending || !message.trim()}
              className="min-h-[48px] rounded-xl bg-[#0f4a66] px-4 font-extrabold text-white disabled:opacity-50"
            >
              {t('send')}
            </button>
          </form>
        </aside>
      )}
    </>
  );
}
