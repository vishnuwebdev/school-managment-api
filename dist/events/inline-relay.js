import { processEvent, relayOutbox } from './processor.js';
import { emailTick } from '../modules/email/mailings.js';
/**
 * Outbox processing without Redis/BullMQ: poll pending outbox rows and run
 * their handlers (invitation and password-reset emails) right here. Rows are
 * claimed with FOR UPDATE SKIP LOCKED, so several API instances are safe, and
 * the consumption ledger keeps every handler at most once per event. A failing
 * handler marks the row for retry with back-off, as the queue relay does.
 *
 * Returns a stop function that resolves once the current pass has finished.
 */
export function startInlineOutboxRelay(deps) {
    let running = true;
    let lastTick = 0;
    const loop = (async () => {
        while (running) {
            try {
                // Once a minute: re-send waiting emails and start scheduled mailings.
                if (Date.now() - lastTick >= 60_000) {
                    lastTick = Date.now();
                    await emailTick(deps);
                }
                const n = await relayOutbox(deps, (event) => processEvent(deps, event.id));
                if (n === 0)
                    await sleep(deps.env.OUTBOX_POLL_INTERVAL_MS);
            }
            catch (err) {
                deps.log.error({ err }, 'inline outbox relay error');
                await sleep(5000);
            }
        }
    })();
    deps.log.info('outbox events processed in-process (no Redis)');
    return async () => {
        running = false;
        await loop;
    };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms).unref());
