export async function compressImage(
  file: File,
  maxWidth: number = 1080,
  quality: number = 0.8
): Promise<File> {
  // Skip non-images, GIFs, or already-lightweight photos (< 350 KB) for instant upload
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.size < 350 * 1024) {
    return file;
  }

  return new Promise((resolve) => {
    const objectUrl = typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(file) : null;
    const img = new Image();

    const finishWithFile = (out: File) => {
      if (objectUrl) {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {}
      }
      resolve(out);
    };

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return finishWithFile(file);
        }

        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (!blob || blob.size >= file.size) {
              return finishWithFile(file);
            }
            const compressedFile = new File([blob], file.name, {
              type: 'image/jpeg',
              lastModified: Date.now(),
            });
            finishWithFile(compressedFile);
          },
          'image/jpeg',
          quality
        );
      } catch {
        finishWithFile(file);
      }
    };

    img.onerror = () => finishWithFile(file);

    if (objectUrl) {
      img.src = objectUrl;
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      img.src = (event.target?.result as string) || '';
    };
    reader.onerror = () => finishWithFile(file);
    reader.readAsDataURL(file);
  });
}
