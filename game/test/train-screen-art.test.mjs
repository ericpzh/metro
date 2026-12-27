import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { CITY_STYLE_IDS } from '../src/sim/cityStyles.ts'
import {
  drawTrainGangwayScreen,
  drawTrainNetworkMap,
  drawTrainRouteScreen,
  drawTrainTvScreen,
  resolveTrainScreenRouteFromStation,
  TRAIN_GANGWAY_SCREEN_H,
  TRAIN_GANGWAY_SCREEN_W,
  TRAIN_MAP_SCREEN_H,
  TRAIN_MAP_SCREEN_W,
  TRAIN_ROUTE_SCREEN_H,
  TRAIN_ROUTE_SCREEN_W,
  TRAIN_TV_SCREEN_H,
  TRAIN_TV_SCREEN_W,
} from '../src/render/trainScreenArt.ts'

const require = createRequire(resolve(import.meta.dirname, '../../tools/unity-assets/package.json'))
const { createCanvas } = require('@napi-rs/canvas')

function renderPng(w, h, draw) {
  const canvas = createCanvas(w, h)
  const ctx = canvas.getContext('2d')
  draw(ctx, w, h)
  return canvas.toBuffer('image/png')
}

test('Guangzhou train screens adapt to lineId and colour across all three displays', () => {
  const routeL3 = renderPng(TRAIN_ROUTE_SCREEN_W, TRAIN_ROUTE_SCREEN_H, (g, w, h) =>
    drawTrainRouteScreen(g, w, h, { city: 'guangzhou', lineId: '3', colour: '#e89e47' }))
  const routeL8 = renderPng(TRAIN_ROUTE_SCREEN_W, TRAIN_ROUTE_SCREEN_H, (g, w, h) =>
    drawTrainRouteScreen(g, w, h, { city: 'guangzhou', lineId: '8', colour: '#00858a' }))
  assert.ok(routeL3.length > 5000, 'Guangzhou Line 3 route LCD should render rich artwork')
  assert.notEqual(Buffer.compare(routeL3, routeL8), 0, 'Different Guangzhou lines must produce distinct route LCDs')

  const tvL3 = renderPng(TRAIN_TV_SCREEN_W, TRAIN_TV_SCREEN_H, (g, w, h) =>
    drawTrainTvScreen(g, w, h, { city: 'guangzhou', lineId: '3', colour: '#e89e47' }))
  const tvL8 = renderPng(TRAIN_TV_SCREEN_W, TRAIN_TV_SCREEN_H, (g, w, h) =>
    drawTrainTvScreen(g, w, h, { city: 'guangzhou', lineId: '8', colour: '#00858a' }))
  assert.ok(tvL8.length > 5000, 'Guangzhou Line 8 sidewall PIS TV should render rich artwork')
  assert.notEqual(Buffer.compare(tvL3, tvL8), 0, 'Different Guangzhou lines must produce distinct PIS TV cards')

  const gwL3 = renderPng(TRAIN_GANGWAY_SCREEN_W, TRAIN_GANGWAY_SCREEN_H, (g, w, h) =>
    drawTrainGangwayScreen(g, w, h, { city: 'guangzhou', lineId: '3', colour: '#e89e47', carNumber: 3 }))
  const gwL8 = renderPng(TRAIN_GANGWAY_SCREEN_W, TRAIN_GANGWAY_SCREEN_H, (g, w, h) =>
    drawTrainGangwayScreen(g, w, h, { city: 'guangzhou', lineId: '8', colour: '#00858a', carNumber: 3 }))
  assert.ok(gwL8.length > 3000, 'Guangzhou Line 8 gangway LED should render rich artwork')
  assert.notEqual(Buffer.compare(gwL3, gwL8), 0, 'Different Guangzhou lines must produce distinct gangway screens')
})

test('all 12 city styles render pairwise distinct route, TV, and gangway screens and honor live station overrides', () => {
  const routes = new Map()
  const tvs = new Map()
  const gangways = new Map()
  const sampleUp = resolveTrainScreenRouteFromStation(
    { name: '中心广场', nameEn: 'Central Square' },
    {
      upTerminus: '东站', upTerminusEn: 'East Station',
      downTerminus: '西站', downTerminusEn: 'West Station',
      upNextStation: '会展中心', upNextStationEn: 'Exhibition Ctr',
      downNextStation: '市民公园', downNextStationEn: 'Civic Park',
    },
    1,
  )
  const sampleDown = resolveTrainScreenRouteFromStation(
    { name: '中心广场', nameEn: 'Central Square' },
    {
      upTerminus: '东站', upTerminusEn: 'East Station',
      downTerminus: '西站', downTerminusEn: 'West Station',
      upNextStation: '会展中心', upNextStationEn: 'Exhibition Ctr',
      downNextStation: '市民公园', downNextStationEn: 'Civic Park',
    },
    -1,
  )
  const originOnly = { fromZh: '起点站', toZh: '终点站', stationZh: '起点站', nextStationZh: '第二站' }
  const terminusOnly = { fromZh: '起点站', toZh: '终点站', prevStationZh: '倒数第二站', stationZh: '终点站' }

  for (const city of CITY_STYLE_IDS) {
    const route = renderPng(384, 56, (g, w, h) => drawTrainRouteScreen(g, w, h, { city, lineId: '1' }))
    const tv = renderPng(320, 192, (g, w, h) => drawTrainTvScreen(g, w, h, { city, lineId: '1' }))
    const gw = renderPng(256, 50, (g, w, h) => drawTrainGangwayScreen(g, w, h, { city, lineId: '1' }))
    const netMap = renderPng(TRAIN_MAP_SCREEN_W / 2, TRAIN_MAP_SCREEN_H / 2, (g, w, h) => drawTrainNetworkMap(g, w, h, { city }))
    assert.ok(route.length > 1000, `${city} route screen non-empty`)
    assert.ok(tv.length > 1000, `${city} TV screen non-empty`)
    assert.ok(gw.length > 500, `${city} gangway screen non-empty`)
    assert.ok(netMap.length > 1000, `${city} network map poster non-empty`)

    // Live station override & directional flip must visibly update every city's screens
    const routeUp = renderPng(384, 56, (g, w, h) => drawTrainRouteScreen(g, w, h, { city, lineId: '1', ...sampleUp }))
    const routeDown = renderPng(384, 56, (g, w, h) => drawTrainRouteScreen(g, w, h, { city, lineId: '1', ...sampleDown }))
    assert.notEqual(Buffer.compare(route, routeUp), 0, `${city} live route must override studio default`)
    assert.notEqual(Buffer.compare(routeUp, routeDown), 0, `${city} up and down route LCDs must differ`)

    // Terminus edge cases (no prev / no next) must render cleanly
    const routeOrigin = renderPng(384, 56, (g, w, h) => drawTrainRouteScreen(g, w, h, { city, lineId: '1', ...originOnly }))
    const routeTerm = renderPng(384, 56, (g, w, h) => drawTrainRouteScreen(g, w, h, { city, lineId: '1', ...terminusOnly }))
    assert.ok(routeOrigin.length > 1000 && routeTerm.length > 1000, `${city} terminus edge cases must render`)

    for (const [other, buf] of routes) {
      assert.notEqual(Buffer.compare(buf, route), 0, `${city} route LCD must differ from ${other}`)
    }
    for (const [other, buf] of tvs) {
      assert.notEqual(Buffer.compare(buf, tv), 0, `${city} TV screen must differ from ${other}`)
    }
    for (const [other, buf] of gangways) {
      assert.notEqual(Buffer.compare(buf, gw), 0, `${city} gangway screen must differ from ${other}`)
    }
    routes.set(city, route)
    tvs.set(city, tv)
    gangways.set(city, gw)
  }
})

test('live station endpoints and next station override LCDs directionally and fall back cleanly when undefined', () => {
  const zooStation = { name: '动物园', nameEn: 'Zoo' }
  const line5 = {
    upTerminus: '文冲',
    upTerminusEn: 'Wenchong',
    downTerminus: '滘口',
    downTerminusEn: 'Jiaokou',
    upNextStation: '杨箕',
    upNextStationEn: 'Yangji',
    downNextStation: '区庄',
    downNextStationEn: 'Ouzhuang',
  }

  const upRoute = resolveTrainScreenRouteFromStation(zooStation, line5, 1)
  assert.deepEqual(upRoute, {
    fromZh: '滘口', fromEn: 'Jiaokou',
    toZh: '文冲', toEn: 'Wenchong',
    prevStationZh: '区庄', prevStationEn: 'Ouzhuang',
    stationZh: '动物园', stationEn: 'Zoo',
    nextStationZh: '杨箕', nextStationEn: 'Yangji',
  })

  const downRoute = resolveTrainScreenRouteFromStation(zooStation, line5, -1)
  assert.deepEqual(downRoute, {
    fromZh: '文冲', fromEn: 'Wenchong',
    toZh: '滘口', toEn: 'Jiaokou',
    prevStationZh: '杨箕', prevStationEn: 'Yangji',
    stationZh: '动物园', stationEn: 'Zoo',
    nextStationZh: '区庄', nextStationEn: 'Ouzhuang',
  })

  const fallbackRoute = resolveTrainScreenRouteFromStation({ name: '   ' }, { upTerminus: '', downTerminus: '' }, 1)
  assert.deepEqual(fallbackRoute, {})

  const defaultRoutePng = renderPng(TRAIN_ROUTE_SCREEN_W, TRAIN_ROUTE_SCREEN_H, (g, w, h) =>
    drawTrainRouteScreen(g, w, h, { city: 'guangzhou', lineId: '5', colour: '#c70541' }))
  const fallbackRoutePng = renderPng(TRAIN_ROUTE_SCREEN_W, TRAIN_ROUTE_SCREEN_H, (g, w, h) =>
    drawTrainRouteScreen(g, w, h, { city: 'guangzhou', lineId: '5', colour: '#c70541', ...fallbackRoute }))
  assert.equal(Buffer.compare(defaultRoutePng, fallbackRoutePng), 0, 'undefined station fields must fall back identically to studio defaults')

  const upRoutePng = renderPng(TRAIN_ROUTE_SCREEN_W, TRAIN_ROUTE_SCREEN_H, (g, w, h) =>
    drawTrainRouteScreen(g, w, h, { city: 'guangzhou', lineId: '5', colour: '#c70541', ...upRoute }))
  const downRoutePng = renderPng(TRAIN_ROUTE_SCREEN_W, TRAIN_ROUTE_SCREEN_H, (g, w, h) =>
    drawTrainRouteScreen(g, w, h, { city: 'guangzhou', lineId: '5', colour: '#c70541', ...downRoute }))
  assert.notEqual(Buffer.compare(upRoutePng, defaultRoutePng), 0, 'live station data must override default route LCD')
  assert.notEqual(Buffer.compare(upRoutePng, downRoutePng), 0, 'up and down directions must render distinct route LCDs')

  const upTvPng = renderPng(TRAIN_TV_SCREEN_W, TRAIN_TV_SCREEN_H, (g, w, h) =>
    drawTrainTvScreen(g, w, h, { city: 'guangzhou', lineId: '5', colour: '#c70541', ...upRoute }))
  const downTvPng = renderPng(TRAIN_TV_SCREEN_W, TRAIN_TV_SCREEN_H, (g, w, h) =>
    drawTrainTvScreen(g, w, h, { city: 'guangzhou', lineId: '5', colour: '#c70541', ...downRoute }))
  assert.notEqual(Buffer.compare(upTvPng, downTvPng), 0, 'up and down directions must render distinct PIS TVs')

  const upGwPng = renderPng(TRAIN_GANGWAY_SCREEN_W, TRAIN_GANGWAY_SCREEN_H, (g, w, h) =>
    drawTrainGangwayScreen(g, w, h, { city: 'guangzhou', lineId: '5', colour: '#c70541', ...upRoute }))
  const downGwPng = renderPng(TRAIN_GANGWAY_SCREEN_W, TRAIN_GANGWAY_SCREEN_H, (g, w, h) =>
    drawTrainGangwayScreen(g, w, h, { city: 'guangzhou', lineId: '5', colour: '#c70541', ...downRoute }))
  assert.notEqual(Buffer.compare(upGwPng, downGwPng), 0, 'up and down directions must render distinct gangway screens')
})
