const levels = { info: 'INFO', warn: 'WARN', error: 'ERROR', debug: 'DEBUG' };
function log(level, ...args) {
    if (levels[level]) {
        console.log(`[${levels[level]}]`, ...args);
    } else {
        console.log('[LOG]', ...args);
    }
}

export const info = (...args) => log('info', ...args);
export const warn = (...args) => log('warn', ...args);
export const error = (...args) => log('error', ...args);
export const debug = (...args) => log('debug', ...args);
