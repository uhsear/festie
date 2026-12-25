/** A face in words. `old`: the position is old or unsure, which the disc shows with a dashed ring. */
export const faceLabel = (name: string, old = false): string => (old ? `${name}, last seen a while ago` : name);
