// The plugin's sources import each other without an extension (Orca's loader allows that; Node does not).
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context)
  } catch (e) {
    if (specifier.startsWith('.') && e.code === 'ERR_MODULE_NOT_FOUND') return next(specifier + '.ts', context)
    throw e
  }
}
