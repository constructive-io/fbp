/**
 * @fbp/spec - Path utilities
 *
 * Path format: "/" for root, "/nodeName" for root-level node, "/parent/child" for nested
 */

// =============================================================================
// PATH UTILITIES
// =============================================================================

/**
 * Parse a path string into segments.
 * "/" -> []
 * "/foo" -> ["foo"]
 * "/foo/bar" -> ["foo", "bar"]
 */
export function parsePath(path: string): string[] {
  if (path === '/' || path === '') return [];
  const normalized = path.startsWith('/') ? path.slice(1) : path;
  return normalized.split('/').filter(Boolean);
}

/**
 * Join path segments into a path string.
 * [] -> "/"
 * ["foo"] -> "/foo"
 * ["foo", "bar"] -> "/foo/bar"
 */
export function joinPath(segments: string[]): string {
  if (segments.length === 0) return '/';
  return '/' + segments.join('/');
}

/**
 * Get the parent path.
 * "/" -> "/"
 * "/foo" -> "/"
 * "/foo/bar" -> "/foo"
 */
export function getParentPath(path: string): string {
  const segments = parsePath(path);
  if (segments.length === 0) return '/';
  return joinPath(segments.slice(0, -1));
}

/**
 * Get the node name from a path.
 * "/" -> null
 * "/foo" -> "foo"
 * "/foo/bar" -> "bar"
 */
export function getNodeName(path: string): string | null {
  const segments = parsePath(path);
  if (segments.length === 0) return null;
  return segments[segments.length - 1];
}

/**
 * Check if a path is the root.
 */
export function isRootPath(path: string): boolean {
  return path === '/' || path === '';
}
