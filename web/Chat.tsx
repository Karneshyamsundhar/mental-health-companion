import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { type Helpline, type Message, api, messageOf } from './api.ts';
import { Helplines } from './Helplines.tsx';

export function Chat({ name, helplines }: { name: string; helplines: Helpline[] }) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [demo, setDemo] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.messages().then(setMessages, (failure) => setError(messageOf(failure)));
    api.health().then((health) => setDemo(health.demo), () => {});
  }, []);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages, pending]);

  async function send(event?: FormEvent) {
    event?.preventDefault();
    const content = draft.trim();
    if (!content || pending) return;
    setPending(content);
    setDraft('');
    setError('');
    try {
      const added = await api.send(content);
      setMessages((current) => [...(current ?? []), ...added]);
    } catch (failure) {
      setError(messageOf(failure));
      setDraft(content); // keep what the person wrote
    } finally {
      setPending('');
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  }

  return (
    <section className="chat">
      {demo && (
        <p className="notice">
          Demo mode: replies are fixed examples. Set LLM_API_KEY on the server for AI replies.
        </p>
      )}
      <div className="messages" role="log" aria-label="Conversation">
        {messages?.length === 0 && !pending && (
          <p className="empty">Hello {name}. How are you feeling today?</p>
        )}
        {messages?.map((message) => (
          <div key={message.id} className={`message ${message.role}`}>
            <p>{message.content}</p>
            {message.role === 'assistant' && message.crisis && <Helplines items={helplines} />}
          </div>
        ))}
        {pending && (
          <>
            <div className="message user">
              <p>{pending}</p>
            </div>
            <p className="typing">Companion is writing…</p>
          </>
        )}
        <div ref={end} />
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <form className="composer" onSubmit={send}>
        <textarea
          aria-label="Your message"
          placeholder="Write a message"
          rows={2}
          maxLength={4000}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <button disabled={!draft.trim() || Boolean(pending)}>Send</button>
      </form>
    </section>
  );
}
