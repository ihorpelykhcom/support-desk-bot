export async function constantTimeEqual(expected: string, received: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [expectedHash, receivedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(String(expected ?? ''))),
    crypto.subtle.digest('SHA-256', encoder.encode(String(received ?? ''))),
  ]);
  const left = new Uint8Array(expectedHash);
  const right = new Uint8Array(receivedHash);
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}
