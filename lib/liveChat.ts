/**
 * Embedded Chat (https://www.embedded-chat.com) — site group chat.
 *
 * 1. Sign up (15-day trial, no card): https://www.embedded-chat.com/user/signup/
 * 2. Copy project token from dashboard (e.g. 15267)
 * 3. Set NEXT_PUBLIC_EMBEDDED_CHAT_TOKEN in .env.local
 * 4. Theme / Custom CSS / slow mode in their admin panel
 * 5. Leave restricted domain empty while testing localhost; add prod domain later
 */

export const EMBEDDED_CHAT_TOKEN = process.env.NEXT_PUBLIC_EMBEDDED_CHAT_TOKEN?.trim() || '';

export const EMBEDDED_CHAT_SCRIPT =
    process.env.NEXT_PUBLIC_EMBEDDED_CHAT_SCRIPT?.trim() ||
    'https://www.embedded-chat.com/resource/chat.js';

/** WhatsApp link in the chat panel footer (channel/group — not the embed). */
export const LIVE_CHAT_WHATSAPP_INVITE =
    process.env.NEXT_PUBLIC_WHATSAPP_INVITE?.trim() ||
    'https://whatsapp.com/channel/0029Va9ymy8CBtx5wFzacA0g';

export const liveChatConfigured = Boolean(EMBEDDED_CHAT_TOKEN);

/** Init args — `not_main_chat` skips their floating FAB; we only use the inline `.embedded-chat` mount. */
export type EmbeddedChatInitArgs = {
    not_main_chat?: boolean;
    start_closed?: boolean;
    edit_mode?: boolean;
};

declare global {
    interface Window {
        embeddedChat?: {
            init: (
                token: string,
                callback?: (response?: unknown) => void,
                onFailure?: (...args: unknown[]) => void,
                args?: EmbeddedChatInitArgs
            ) => void;
            hideChat?: () => void;
            setUser?: (user: unknown) => void;
            setRoom?: (room: string) => void;
            on?: (event: string, cb: (...args: unknown[]) => void) => void;
        };
        embeddedChatAsyncInit?: () => void;
    }
}

/** Kill Embedded Chat’s own circular launcher if it was mounted (e.g. before not_main_chat). */
export function stripEmbeddedChatLauncher() {
    if (typeof document === 'undefined') return;
    document.getElementById('embedded-chat-bar-container')?.remove();
}
