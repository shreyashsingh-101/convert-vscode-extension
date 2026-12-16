import { mkdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

export async function readLocal<T>(file: string, fallback: T): Promise<T> {
  try { return JSON.parse(await readFile(file, "utf8")); }
  catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") { return fallback; }
    throw err;
  }
}

export async function locked<T>(file: string, action: () => Promise<T>) {
  const lock = file + ".lock";
  await mkdir(dirname(file), {recursive: true, mode: 0o700});
  for (let i = 0; ; i++) {
    try { await mkdir(lock); break; }
    catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST" || i >= 160) { throw Error("Unable to lock local Convert data. Retry shortly."); }
      const info = await stat(lock).catch(() => undefined);
      if (info && Date.now() - info.mtimeMs > 120000) { await rm(lock, {recursive:true,force:true}); }
      await delay(35);
    }
  }
  const heartbeat = setInterval(() => {
    const now = new Date();
    void utimes(lock,now,now).catch(() => undefined);
  },10000);
  try { return await action(); }
  finally {
    clearInterval(heartbeat);
    await rm(lock, {recursive:true,force:true});
  }
}

export async function updateLocal<T>(file: string, initial: T, change: (data:T) => void | Promise<void>) {
  return locked(file, async () => {
    const data = await readLocal(file, initial);
    await change(data);
    const temp = file + "." + randomUUID();
    await writeFile(temp, JSON.stringify(data), {mode: 0o600});
    await rename(temp, file);
    return data;
  });
}
