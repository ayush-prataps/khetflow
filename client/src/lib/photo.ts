const LONGEST_SIDE = 1280;

/** Makes a phone photo small enough for a weak network. Always a JPEG, whatever the phone took. */
export async function shrinkPhoto(file: File) {
  const address = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    const scale = Math.min(1, LONGEST_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.75));
    if (!small) throw new Error('No picture');
    return small;
  } catch {
    throw new Error('This photo could not be opened. Please take it again.');
  } finally {
    URL.revokeObjectURL(address);
  }
}
