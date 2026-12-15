'use client';

import { Component, memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';
import { nameProblem, useChat } from '@/lib/useChat';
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

interface Props {
    /** Subscribed only while open. */
    open: boolean;
    /** live/meta/chat */
    chatOn: boolean;
    /** live/meta/slow (seconds between one person's messages) */
    slowS?: number | null;
    onClose?: () => void;
    /** Admin: extra controls per message. */
    moderate?: (m: ChatMessage) => React.ReactNode;
    className?: string;
    style?: React.CSSProperties;
}

/**
 * Live chat. Wrapped in an error boundary: whatever goes wrong inside chat, the auction
 * page keeps working and the panel just says chat is closed.
 */
export default function ChatPanel(props: Props) {
    return (
        <ChatBoundary fallback={<Frame {...props}><Closed /></Frame>}>
            <ChatInner {...props} />
        </ChatBoundary>
    );
}

class ChatBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
    state = { failed: false };
    static getDerivedStateFromError() {
        return { failed: true };
    }
    componentDidCatch(e: unknown) {
        console.warn('chat crashed; showing it as closed', e);
    }
    render() {
        return this.state.failed ? this.props.fallback : this.props.children;
    }
}

function Frame({ onClose, className, style, chatOn, children }: Props & { children: ReactNode }) {
    return (
        <div className={cn('flex min-h-0 flex-col rounded-xl border border-border bg-card', className)} style={style}>
            <div className="flex items-center gap-2 border-b border-border px-3 py-1.5">
                <MessageCircle className="h-4 w-4 text-primary" />
                <span className="text-sm font-semibold">Live chat</span>
                {!chatOn && <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold uppercase text-muted-foreground">Closed</span>}
                {onClose && (
                    <button onClick={onClose} className="-mr-1 ml-auto flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted" aria-label="Close chat">
                        <X className="h-4 w-4" />
                    </button>
                )}
            </div>
            {children}
        </div>
    );
}

function Closed() {
    return (
        <div className="flex flex-1 items-center justify-center p-4">
            <p className="text-center text-xs text-muted-foreground">Chat is closed right now.</p>
        </div>
    );
}

const Row = memo(function Row({ m, moderate }: { m: ChatMessage; moderate?: (m: ChatMessage) => React.ReactNode }) {
    return (
        <div className="group flex items-start gap-1.5 break-words">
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
    );
});

function ChatInner(props: Props) {
    const { open, chatOn, slowS, moderate } = props;
    const admin = Boolean(moderate);
    const { messages, name, setName, send, cooldownUntil, readyAt, unavailable, gapMs } = useChat(open, { slowS, admin, chatOn });
    const [text, setText] = useState('');
    const [nameInput, setNameInput] = useState('');
    const [nameErr, setNameErr] = useState<string | null>(null);
    const [err, setErr] = useState<string | null>(null);
    const [sending, setSending] = useState(false);
    const [now, setNow] = useState(0);
    const listRef = useRef<HTMLDivElement>(null);
    const stick = useRef(true);

    // Tick only while waiting (drives the button countdown)
    const waitUntil = Math.max(cooldownUntil, readyAt);
    useEffect(() => {
        // always tick once (a wait already over must read as 0, not as "until time 0")
        const tick = () => {
            const n = Date.now();
            setNow(n);
            if (n >= waitUntil) clearInterval(t);
        };
        const t = setInterval(tick, 250);
        const first = setTimeout(tick, 0);
        return () => {
            clearInterval(t);
            clearTimeout(first);
        };
    }, [waitUntil]);
    // before the first tick (now = 0) show no countdown; send() itself still checks the wait
    const waitS = now ? Math.max(0, Math.ceil((waitUntil - now) / 1000)) : 0;
    const joining = readyAt > now && waitS > 0;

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

    const closed = !chatOn || unavailable;
    const slowNote = gapMs > 3000 ? `Slow mode: one message every ${gapMs / 1000} s.` : 'One message every 3 s.';

    return (
        <Frame {...props}>
            <div
                ref={listRef}
                onScroll={(e) => {
                    const el = e.currentTarget;
                    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
                }}
                className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain px-3 py-2 text-sm"
            >
                {messages.length === 0 && (
                    <p className="py-8 text-center text-xs text-muted-foreground">{closed ? 'Chat is closed right now.' : 'No messages yet. Say hi!'}</p>
                )}
                {messages.map((m) => (
                    <Row key={m.id} m={m} moderate={moderate} />
                ))}
            </div>

            <div className="border-t border-border p-2">
                {closed ? (
                    <p className="py-1 text-center text-xs text-muted-foreground">Chat is closed right now.</p>
                ) : !name ? (
                    <form
                        className="space-y-1"
                        onSubmit={(e) => {
                            e.preventDefault();
                            const n = nameInput.trim();
                            const problem = n ? nameProblem(n, admin) : null;
                            setNameErr(problem);
                            if (n && !problem) setName(n);
                        }}
                    >
                        <div className="flex gap-2">
                            <Input
                                value={nameInput}
                                onChange={(e) => setNameInput(e.target.value)}
                                maxLength={CHAT_NAME_MAX}
                                placeholder="Your name to join the chat"
                                aria-label="Your chat name"
                                autoComplete="nickname"
                                // 16 px on phones: iOS zooms into smaller inputs
                                className="text-base sm:text-sm"
                            />
                            <Button type="submit" disabled={!nameInput.trim()}>
                                Join
                            </Button>
                        </div>
                        {nameErr && <p className="text-[11px] text-destructive">{nameErr}</p>}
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
                                enterKeyHint="send"
                                className="text-base sm:text-sm"
                            />
                            <Button type="submit" className="min-w-12" disabled={!text.trim() || sending || waitS > 0} aria-label="Send">
                                {waitS > 0 ? `${waitS}s` : <Send />}
                            </Button>
                        </form>
                        <div className="mt-1 flex justify-between gap-2 text-[10px] text-muted-foreground">
                            <span className={cn(err && 'text-destructive')}>
                                {err ?? (joining ? `New here: you can chat in ${waitS} s.` : `Be nice. ${slowNote} No links.`)}
                            </span>
                            <button className="shrink-0 underline-offset-2 hover:underline" onClick={() => setName('')}>
                                Change name
                            </button>
                        </div>
                    </>
                )}
            </div>
        </Frame>
    );
}
