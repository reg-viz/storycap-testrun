import { describe, test, expect, vi, beforeEach } from 'vitest';
import type { ScreenshotContext } from './context';
import { createHookProcessor, type ScreenshotHook } from './hook';

describe('createHookProcessor', () => {
  type MockPage = { id: string };
  type MockContext = ScreenshotContext;
  type Hook = ScreenshotHook<MockPage, MockContext>;
  type SetupHook = NonNullable<Hook['setup']>;
  type PreCaptureHook = NonNullable<Hook['preCapture']>;
  type PostCaptureHook = NonNullable<Hook['postCapture']>;

  let mockPage: MockPage;
  let mockContext: MockContext;

  beforeEach(() => {
    mockPage = { id: 'page-1' };
    mockContext = { id: 'test-id', name: 'test-name' };
  });

  test('should execute all hooks in sequence for setup', async () => {
    const setupOrder: number[] = [];
    const hooks: Hook[] = [
      {
        setup: vi.fn<SetupHook>().mockImplementation(async () => {
          setupOrder.push(1);
        }),
      },
      {
        setup: vi.fn<SetupHook>().mockImplementation(async () => {
          setupOrder.push(2);
        }),
      },
      {
        setup: vi.fn<SetupHook>().mockImplementation(async () => {
          setupOrder.push(3);
        }),
      },
    ];

    const processor = createHookProcessor(hooks);
    await processor.setup(mockPage, mockContext);

    expect(setupOrder).toEqual([1, 2, 3]);
    expect(hooks[0]!.setup).toHaveBeenCalledWith(mockPage, mockContext);
    expect(hooks[1]!.setup).toHaveBeenCalledWith(mockPage, mockContext);
    expect(hooks[2]!.setup).toHaveBeenCalledWith(mockPage, mockContext);
  });

  test('should execute all hooks in sequence for preCapture', async () => {
    const captureOrder: number[] = [];
    const hooks: Hook[] = [
      {
        preCapture: vi.fn<PreCaptureHook>().mockImplementation(async () => {
          captureOrder.push(1);
        }),
      },
      {
        preCapture: vi.fn<PreCaptureHook>().mockImplementation(async () => {
          captureOrder.push(2);
        }),
      },
      {
        preCapture: vi.fn<PreCaptureHook>().mockImplementation(async () => {
          captureOrder.push(3);
        }),
      },
    ];

    const processor = createHookProcessor(hooks);
    await processor.preCapture(mockPage, mockContext);

    expect(captureOrder).toEqual([1, 2, 3]);
    expect(hooks[0]!.preCapture).toHaveBeenCalledWith(mockPage, mockContext);
    expect(hooks[1]!.preCapture).toHaveBeenCalledWith(mockPage, mockContext);
    expect(hooks[2]!.preCapture).toHaveBeenCalledWith(mockPage, mockContext);
  });

  test('should execute all hooks in sequence for postCapture', async () => {
    const postOrder: number[] = [];
    const filepath = '/test/screenshot.png';
    const hooks: Hook[] = [
      {
        postCapture: vi.fn<PostCaptureHook>().mockImplementation(async () => {
          postOrder.push(1);
        }),
      },
      {
        postCapture: vi.fn<PostCaptureHook>().mockImplementation(async () => {
          postOrder.push(2);
        }),
      },
      {
        postCapture: vi.fn<PostCaptureHook>().mockImplementation(async () => {
          postOrder.push(3);
        }),
      },
    ];

    const processor = createHookProcessor(hooks);
    await processor.postCapture(mockPage, mockContext, filepath);

    expect(postOrder).toEqual([1, 2, 3]);
    expect(hooks[0]!.postCapture).toHaveBeenCalledWith(
      mockPage,
      mockContext,
      filepath,
    );
    expect(hooks[1]!.postCapture).toHaveBeenCalledWith(
      mockPage,
      mockContext,
      filepath,
    );
    expect(hooks[2]!.postCapture).toHaveBeenCalledWith(
      mockPage,
      mockContext,
      filepath,
    );
  });

  test('should skip undefined hook methods', async () => {
    const hooks: Hook[] = [
      { setup: vi.fn<SetupHook>() },
      {}, // empty hook with no methods
      {
        preCapture: vi.fn<PreCaptureHook>(),
        postCapture: vi.fn<PostCaptureHook>(),
      },
    ];

    const processor = createHookProcessor(hooks);

    await processor.setup(mockPage, mockContext);
    await processor.preCapture(mockPage, mockContext);
    await processor.postCapture(mockPage, mockContext, '/test/file.png');

    expect(hooks[0]!.setup).toHaveBeenCalledTimes(1);
    expect(hooks[2]!.preCapture).toHaveBeenCalledTimes(1);
    expect(hooks[2]!.postCapture).toHaveBeenCalledTimes(1);
  });

  test('should propagate errors from hooks', async () => {
    const error = new Error('Hook error');
    const hooks: Hook[] = [
      { setup: vi.fn<SetupHook>() },
      { setup: vi.fn<SetupHook>().mockRejectedValue(error) },
      { setup: vi.fn<SetupHook>() }, // should not be called due to error
    ];

    const processor = createHookProcessor(hooks);

    await expect(processor.setup(mockPage, mockContext)).rejects.toThrow(
      'Hook error',
    );

    expect(hooks[0]!.setup).toHaveBeenCalledTimes(1);
    expect(hooks[1]!.setup).toHaveBeenCalledTimes(1);
    expect(hooks[2]!.setup).not.toHaveBeenCalled();
  });

  test('should work with empty hooks array', async () => {
    const hooks: Hook[] = [];
    const processor = createHookProcessor(hooks);

    // Should not throw errors
    await expect(
      processor.setup(mockPage, mockContext),
    ).resolves.toBeUndefined();
    await expect(
      processor.preCapture(mockPage, mockContext),
    ).resolves.toBeUndefined();
    await expect(
      processor.postCapture(mockPage, mockContext, '/test/file.png'),
    ).resolves.toBeUndefined();
  });

  test('should handle async hooks correctly', async () => {
    const delays: number[] = [];
    const hooks: Hook[] = [
      {
        setup: vi.fn<SetupHook>().mockImplementation(async () => {
          await new Promise((resolve) => setTimeout(resolve, 10));
          delays.push(1);
        }),
      },
      {
        setup: vi.fn<SetupHook>().mockImplementation(async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          delays.push(2);
        }),
      },
    ];

    const processor = createHookProcessor(hooks);
    await processor.setup(mockPage, mockContext);

    // Should maintain order despite different async delays
    expect(delays).toEqual([1, 2]);
  });

  test('should handle mixed sync and async hooks', async () => {
    const executionOrder: string[] = [];
    const hooks: Hook[] = [
      {
        setup: vi.fn<SetupHook>().mockImplementation(() => {
          executionOrder.push('sync1');
          return Promise.resolve();
        }),
      },
      {
        setup: vi.fn<SetupHook>().mockImplementation(async () => {
          await new Promise((resolve) => setTimeout(resolve, 1));
          executionOrder.push('async');
        }),
      },
      {
        setup: vi.fn<SetupHook>().mockImplementation(() => {
          executionOrder.push('sync2');
          return Promise.resolve();
        }),
      },
    ];

    const processor = createHookProcessor(hooks);
    await processor.setup(mockPage, mockContext);

    expect(executionOrder).toEqual(['sync1', 'async', 'sync2']);
  });

  test.each(['setup', 'preCapture', 'postCapture'] as const)(
    'should start no further %s hook once the signal aborts',
    async (phase) => {
      const controller = new AbortController();
      const reason = new Error('aborted');
      const first = vi
        .fn<() => Promise<void>>()
        .mockImplementation(async () => {
          controller.abort(reason);
        });
      const second = vi.fn<() => Promise<void>>();
      const processor = createHookProcessor<MockPage, MockContext>(
        [{ [phase]: first }, { [phase]: second }],
        controller.signal,
      );

      await expect(
        processor[phase](mockPage, mockContext, '/test/screenshot.png'),
      ).rejects.toBe(reason);

      expect(first).toHaveBeenCalledTimes(1);
      expect(second).not.toHaveBeenCalled();
    },
  );

  describe('teardown', () => {
    type TeardownHook = NonNullable<Hook['teardown']>;

    test('should run hooks in reverse order', async () => {
      const order: number[] = [];
      const hooks: Hook[] = [1, 2, 3].map((n) => ({
        teardown: vi.fn<TeardownHook>().mockImplementation(async () => {
          order.push(n);
        }),
      }));

      await createHookProcessor(hooks).teardown(mockPage, mockContext);

      expect(order).toEqual([3, 2, 1]);
      expect(hooks[0]!.teardown).toHaveBeenCalledWith(mockPage, mockContext);
    });

    test('should run every hook even after the signal aborted', async () => {
      const controller = new AbortController();
      controller.abort(new Error('aborted'));
      const first = vi.fn<TeardownHook>();
      const second = vi.fn<TeardownHook>();

      await createHookProcessor<MockPage, MockContext>(
        [{ teardown: first }, { teardown: second }],
        controller.signal,
      ).teardown(mockPage, mockContext);

      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(1);
    });

    test('should run the remaining hooks and reject with the error when one rejects', async () => {
      const error = new Error('teardown failed');
      const first = vi.fn<TeardownHook>();
      const processor = createHookProcessor<MockPage, MockContext>([
        { teardown: first },
        { teardown: vi.fn<TeardownHook>().mockRejectedValue(error) },
      ]);

      await expect(processor.teardown(mockPage, mockContext)).rejects.toBe(
        error,
      );
      expect(first).toHaveBeenCalledTimes(1);
    });

    test('should reject with an AggregateError when several hooks reject', async () => {
      const first = new Error('first');
      const second = new Error('second');
      const processor = createHookProcessor<MockPage, MockContext>([
        { teardown: vi.fn<TeardownHook>().mockRejectedValue(first) },
        { teardown: vi.fn<TeardownHook>().mockRejectedValue(second) },
      ]);

      const result = processor.teardown(mockPage, mockContext);
      await expect(result).rejects.toBeInstanceOf(AggregateError);
      await expect(result).rejects.toMatchObject({ errors: [second, first] });
    });
  });
});
