export function createError(name, message, meta = {}) {
    return { name, message, ...meta };
}
