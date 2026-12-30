import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { command, validateVideo } from '../demo-video/media.mjs'
import { plates } from './plates.mjs'

export async function edit(output, plan) {
  const take = JSON.parse(readFileSync(resolve(output, 'capture.json'), 'utf8'))
  const { fps, seconds, shots, preRoll, simSpeed } = take
  assert.deepEqual({ preRoll, simSpeed, seconds, shots }, plan, 'The camera plan changed. Recapture before editing.')
  const clean = resolve(output, 'clean.mp4')
  const score = resolve('video/xilang-bgm.wav')
  const film = resolve('video/xilang-tour.mp4')
  const ffmpeg = args => command('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args])
  const audio = ['-map', '1:a:0', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-movflags', '+faststart']
  const inputs = ['-i', clean, '-i', score]
  const unlabelled = resolve(output, 'xilang-no-titles.mp4')
  await ffmpeg([...inputs, '-map', '0:v:0', '-c:v', 'copy', ...audio, unlabelled])
  const cards = await plates(output, shots)
  const filters = []
  for (const [i, { file, at, duration }] of cards.entries()) {
    inputs.push('-loop', '1', '-framerate', String(fps), '-t', String(duration), '-i', file)
    filters.push(`[${i + 2}:v]format=rgba,fade=t=in:d=0.22:alpha=1,` +
      `fade=t=out:st=${duration - 0.32}:d=0.32:alpha=1,setpts=PTS+${at}/TB[plate${i}]`)
    const source = i ? 'v' + i : '0:v'
    filters.push(`[${source}][plate${i}]overlay=80:H-h-64:eof_action=pass:enable='between(t,${at},${at + duration})'[v${i + 1}]`)
  }
  filters.push(`[v${cards.length}]fade=t=out:st=${seconds - 0.55}:d=0.55[out]`)
  const nvenc = (await command('ffmpeg', ['-hide_banner', '-encoders'], { capture: true })).stdout.includes('h264_nvenc')
    && (await command('nvidia-smi', ['-L'], { capture: true }).catch(() => null))?.stdout.includes('GPU')
  const encoder = nvenc
    ? ['-c:v', 'h264_nvenc', '-preset', 'p6', '-rc', 'vbr', '-cq', '17', '-b:v', '0']
    : ['-c:v', 'libx264', '-preset', 'fast', '-crf', '16']
  await ffmpeg([...inputs, '-filter_complex', filters.join(';'), '-map', '[out]', ...encoder,
    '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    ...audio, '-metadata', 'title=西塱站 · Xilang Station | Station Designer', '-metadata', 'comment=Music — Through Xilang', film])
  const delivery = await validateVideo(film, seconds, take)
  const frames = shots.map(s => 'eq(n,' + Math.round((s.start + s.end) * fps / 2) + ')')
  await ffmpeg(['-i', film, '-vf', "select='" + frames.join('+') + "',scale=512:288,tile=3x5:padding=5:color=0xf4f3ed",
    '-frames:v', '1', '-q:v', '2', resolve(output, 'contact-sheet.jpg')])
  writeFileSync(resolve(output, 'delivery.json'), JSON.stringify({ film, unlabelled, score, ...delivery }, null, 2))
  console.log(film, delivery)
}
