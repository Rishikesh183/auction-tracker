'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';
import { useChat } from '@/lib/useChat';
import { CHAT_MAX, CHAT_NAME_MAX, type ChatMessage } from '@/lib/auction';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/** Stable colour per user, so conversations are easy to follow. */
function nameColor(uid: string) {
    let h = 0;
    for (let i = 0; i < uid.length; i++) h = (h * 31 + uid.charCodeAt(i)) % 360;
    return `hsl(${h} 70% 68%)`;
}

const time = (at: number) => new Date(at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

export default function ChatPanel({
    open,
    chatOn,
    onClose,
    moderate,
    className,
}: {
    /** Subscribed only while open. */
    open: boolean;
    /** live/meta/chat */
    chatOn: boolean;
    onClose?: () => void;
    /** Admin: extra controls per message. */
    moderate?: (m: ChatMessage) => React.ReactNode;
    className?: string;
}) {
    const { messages, name, setName, send, cooldownUntil } = useChat(open);
    const [text, setText] = useState('');
    const [nameInput, setNameInput] = useState('');
    const [err, setErr] = useState<string | null>(null);
    const [sending, setSending] = useState(false);
    const [now, setNow] = useState(0);
    const listRef = useRef<HTMLDivElement>(null);
    const stick = useRef(true);

    // Tick only while cooling down (drives the button countdown)
    useEffect(() => {
        if (cooldownUntil <= Date.now()) return;
        const tick = () => {
            setNow(Date.now());
            if (Date.now() >= cooldownUntil) clearInterval(t);
        };
        const t = setInterval(tick, 250);
        const first = setTimeout(tick, 0);
        return () => {
            clearInterval(t);
            clearTimeout(first);
        };
    }, [cooldownUntil]);
    const waitS = Math.max(0, Math.ceil((cooldownUntil - now) / 1000));

    // Auto-scroll when the reader is already at the bottom
    useLayoutEffect(() => {
        const el = listRef.current;
        if (el && stick.current) el.scrollTop = el.scrollHeight;
    }, [messages]);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!text.trim() || sending || waitS > 0) return;
        setSending(true);
        setErr(null);
        try {
            await send(text);
            setText('');
            stick.current = true;
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setSending(false);
        }
    };

    return (
        <div className={cn('flex min-h-0 flex-col rounded-xl border border-border bg-card', className)}>
            <div className="flex items-center gap-2 border-b border-border px-3 py-2">
                <MessageCircle className="h-4 w-4 text-primary" />
                <span className="text-sm font-semibold">Live chat</span>
                {!chatOn && <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold uppercase text-muted-foreground">Closed</span>}
                {onClose && (
                    <button onClick={onClose} className="ml-auto rounded p-1 text-muted-foreground hover:bg-muted" aria-label="Close chat">
                        <X className="h-4 w-4" />
                    </button>
                )}
            </div>

            <div
                ref={listRef}
                onScroll={(e) => {
                    const el = e.currentTarget;
                    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
                }}
                className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-2 text-sm"
            >
                {messages.length === 0 && <p className="py-8 text-center text-xs text-muted-foreground">No messages yet. Say hi!</p>}
                {messages.map((m) => (
                    <div key={m.id} className="group flex items-start gap-1.5 break-words">
                        <div className="min-w-0 flex-1">
                            <span className="mr-1 text-[10px] text-muted-foreground tabular-nums">{m.at ? time(m.at) : ''}</span>
                            <span className="font-semibold" style={{ color: nameColor(m.uid) }}>
                                {m.name}
                            </span>
                            <span className="text-muted-foreground">: </span>
                            <span>{m.text}</span>
                        </div>
                        {moderate?.(m)}
                    </div>
                ))}
            </div>

            <div className="border-t border-border p-2">
                {!chatOn ? (
                    <p className="py-1 text-center text-xs text-muted-foreground">Chat is closed right now.</p>
                ) : !name ? (
                    <form
                        className="flex gap-2"
                        onSubmit={(e) => {
                            e.preventDefault();
                            if (nameInput.trim()) setName(nameInput);
                        }}
                    >
                        <Input
                            value={nameInput}
                            onChange={(e) => setNameInput(e.target.value)}
                            maxLength={CHAT_NAME_MAX}
                            placeholder="Your name to join the chat"
                            aria-label="Your chat name"
                        />
                        <Button type="submit" size="sm" disabled={!nameInput.trim()}>
                            Join
                        </Button>
                    </form>
                ) : (
                    <>
                        <form className="flex gap-2" onSubmit={submit}>
                            <Input
                                value={text}
                                onChange={(e) => setText(e.target.value)}
                                maxLength={CHAT_MAX}
                                placeholder={`Chat as ${name}`}
                                aria-label="Message"
                                autoComplete="off"
                            />
                            <Button type="submit" size="sm" disabled={!text.trim() || sending || waitS > 0} aria-label="Send">
                                {waitS > 0 ? `${waitS}s` : <Send />}
                            </Button>
                        </form>
                        <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
                            <span className={cn(err && 'text-destructive')}>{err ?? 'Be nice. One message every 3 seconds.'}</span>
                            <button className="underline-offset-2 hover:underline" onClick={() => setName('')}>
                                Change name
                            </button>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
