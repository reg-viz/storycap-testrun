// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { PageActivity } from './inspect-page';
import { inspectPage } from './inspect-page';

describe('inspectPage', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <ul id="feed"><li class="item">a</li></ul>
      <div class="card wide extra"><span>0</span><span class="n">1</span></div>
      <section data-testid="clock"><p>12:00</p></section>
    `;
    // happy-dom has no Web Animations; the browser test covers them.
    document.getAnimations = () => [];
  });

  test('should read the own text of each element by selector', async () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<p id="time">  12:01 <b>pm</b>\n  today </p><script>var x = 1;</script>',
    );

    await expect(inspectPage({ type: 'text' })).resolves.toEqual([
      { selector: '#feed > li.item', text: 'a' },
      { selector: 'body > div.card.wide > span:nth-of-type(1)', text: '0' },
      { selector: 'body > div.card.wide > span.n:nth-of-type(2)', text: '1' },
      { selector: 'section[data-testid="clock"] > p', text: '12:00' },
      { selector: '#time', text: '12:01 today' },
      { selector: '#time > b', text: 'pm' },
    ]);
  });

  test('should number the elements that share a selector, each with its own text', async () => {
    // Six levels deep: the selector names the last five, which are the same
    // in both cards.
    document.body.innerHTML = `
      <div class="card"><div class="b"><div class="c"><ul><li><span>12:01</span></li></ul></div></div></div>
      <div class="card"><div class="b"><div class="c"><ul><li><span>12:02</span></li></ul></div></div></div>
    `;

    await expect(inspectPage({ type: 'text' })).resolves.toEqual([
      { selector: 'div.b > div.c > ul > li > span', text: '12:01' },
      { selector: 'div.b > div.c > ul > li > span (2)', text: '12:02' },
    ]);
  });

  const record = async (change: () => void): Promise<PageActivity> => {
    await inspectPage({ type: 'start' });
    change();
    return (await inspectPage({ type: 'finish' })) as PageActivity;
  };

  test('should group the changes by element, the most frequent first', async () => {
    const activity = await record(() => {
      const feed = document.getElementById('feed')!;
      for (let i = 0; i < 3; i += 1) {
        const item = document.createElement('li');
        item.className = 'item';
        feed.append(item);
      }
      feed.firstElementChild!.remove();
      document
        .querySelector('.card span:nth-of-type(2)')!
        .setAttribute('style', 'color: red');
      document.querySelector('[data-testid="clock"] p')!.textContent = '12:01';
    });

    expect(activity).toEqual({
      mutations: [
        { kind: 'added', target: '#feed', node: 'li.item', count: 3 },
        {
          kind: 'text',
          target: 'section[data-testid="clock"] > p',
          count: 2,
        },
        { kind: 'removed', target: '#feed', node: 'li.item', count: 1 },
        {
          kind: 'attribute',
          target: 'body > div.card.wide > span.n:nth-of-type(2)',
          attribute: 'style',
          count: 1,
        },
      ],
      mutationCount: 7,
      animations: [],
    });
  });

  test('should stop recording by itself when it is never finished', async () => {
    const startedAt = performance.now();
    await inspectPage({ type: 'start' });
    const now = vi
      .spyOn(performance, 'now')
      .mockReturnValue(startedAt + 20_000);
    try {
      document.getElementById('feed')!.append(document.createElement('li'));

      const activity = (await inspectPage({ type: 'finish' })) as PageActivity;

      expect(activity.mutationCount).toBe(0);
    } finally {
      now.mockRestore();
    }
  });

  test('should stop recording once finished', async () => {
    await record(() => {});
    document.getElementById('feed')!.append(document.createElement('li'));

    await expect(inspectPage({ type: 'finish' })).rejects.toThrow(
      'Changes to the page were not being recorded.',
    );
  });
});
