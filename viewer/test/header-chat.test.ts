import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { ChatController } from '@boardgamers/protocol/chat';
import { attachChat, ViewerEmitter } from '@boardgamers/protocol/viewer';
import { createTestHost } from '@boardgamers/protocol/testing';
import { init } from '../../engine/src/index.js';
import { HeaderComponent } from '../src/components/header.js';
import type { ViewerRenderContext } from '../src/appearance.js';

const data = init(2, [], {}, 'chat-badge');
const context: ViewerRenderContext = {
  colorBlind: false, avatars: [], platformChat: true, analysis: false,
  replayActive: false, replayIndex: 0, replayEnd: 0
};

function fixture() {
  let click: (() => void) | undefined;
  let opened = 0;
  const container = {
    innerHTML: '',
    querySelector: (selector: string) => selector === '#btn-open-chat' ? {
      addEventListener: (_event: string, listener: () => void) => { click = listener; }
    } : null
  };
  const header = new HeaderComponent(container as unknown as HTMLElement, () => { opened++; });
  return { container, header, click: () => click?.(), opened: () => opened };
}

describe('Header chat unread badge', () => {
  it('starts without a badge and updates/clears with the unread total', () => {
    const { header, container } = fixture();
    for (const count of [undefined, 0, 1, 7, 0]) {
      header.render(data, { ...context, chatUnreadCount: count });
      assert.equal(container.innerHTML.includes('chat-unread-badge'), Boolean(count));
      if (count) {
        assert.match(container.innerHTML, new RegExp(`aria-label="Open game chat — Unread chat messages: ${count}"`));
        assert.match(container.innerHTML, new RegExp(`class="chat-unread-badge" aria-hidden="true">${count}</span>`));
      }
    }
  });

  it('caps the visible number but retains the full accessible count', () => {
    const { header, container } = fixture();
    header.render(data, { ...context, chatUnreadCount: 123 });
    assert.match(container.innerHTML, /aria-hidden="true">99\+<\/span>/);
    assert.match(container.innerHTML, /Unread chat messages: 123/);
  });

  it('hides chat in analysis or without platform chat, even with unread messages', () => {
    const { header, container } = fixture();
    for (const settings of [{ analysis: true }, { platformChat: false }]) {
      header.render(data, { ...context, ...settings, chatUnreadCount: 3 });
      assert.doesNotMatch(container.innerHTML, /btn-open-chat|chat-unread-badge/);
    }
  });

  it('opens platform chat without optimistically removing the badge', () => {
    const f = fixture();
    f.header.render(data, { ...context, chatUnreadCount: 3 });
    f.click();
    assert.equal(f.opened(), 1);
    assert.match(f.container.innerHTML, /chat-unread-badge/);
  });

  it('uses the host total, including messages not in the local timeline, without marking them read', async () => {
    const f = fixture();
    const chat = new ChatController({ readDelayMs: 0 });
    chat.setOpen(false);
    const emitter = new ViewerEmitter();
    const host = createTestHost(emitter);
    const detach = attachChat(emitter, chat);
    const unsubscribe = chat.subscribe(({ unread }) => f.header.render(data, { ...context, chatUnreadCount: unread }));
    try {
      for (const unread of [4, 2, 0]) {
        assert.equal(host.receive('chat:state', { canSend: true, unread }), true);
        assert.equal(chat.unread, unread);
        assert.equal(chat.snapshot.messages.length, 0);
        assert.equal(f.container.innerHTML.includes('chat-unread-badge'), unread > 0);
      }
      host.receive('chat:state', { canSend: true, unread: 4, readState: { userId: 'me', lastReadAt: 0 } });
      host.receive('chat:appended', [{
        _id: '000000000000000000000001', authorId: 'other', type: 'text',
        text: 'Incoming message', createdAt: '2027-01-01T10:00:00.000Z'
      }]);
      await new Promise(resolve => setTimeout(resolve, 10));
      assert.equal(chat.unread, 4);
      assert.equal(chat.snapshot.open, false);
      assert.equal(host.events.some(e => e.event === 'chat:read'), false);
    } finally {
      unsubscribe();
      detach();
      host.destroy();
      emitter.destroy();
    }
  });
});
