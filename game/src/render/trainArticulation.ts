import * as THREE from 'three'
import { carPose, railPose } from '../sim/railSwitch.ts'
import type { TrainDriverRun } from '../sim/trainSchedule.ts'
import { STOCK } from '../sim/stock.ts'
import type { TrainPose } from './models.ts'

/** Preserve the original door rigs and their closed coordinates. A separate
 * pivot moves each rigid car, so the whole consist needn't yaw about its centre. */
export function carPivots(group:THREE.Group,pose:TrainPose) {
  const span=STOCK[pose.stock].length
  const cars=Array.from({length:pose.cars},()=>new THREE.Group())
  const box=new THREE.Box3(),centre=new THREE.Vector3()
  const temp=new THREE.Group()
  for(const child of group.children.slice()) {
    temp.add(child)
    const x=box.setFromObject(child).getCenter(centre).x
    const index=Math.max(0,Math.min(cars.length-1,Math.floor(x/span+cars.length/2)))
    cars[index].add(child)
  }
  group.add(...cars)
  group.userData.carPivots=cars
}

export function articulate(group:THREE.Group,route:NonNullable<TrainDriverRun['route']>,distance:number) {
  const cars=group.userData.carPivots as THREE.Group[]
  const pose=group.userData.trainPose as TrainPose
  const scale=pose.modelScale??1, span=STOCK[pose.stock].length*scale
  const base=railPose(route.path,route.distance)
  const here=railPose(route.path,distance)
  const c=Math.cos(route.yaw),s=Math.sin(route.yaw)
  // Recover the common berth once per snapshot, then interpolate *distance*
  // through the curve, avoiding the straight chord between worker ticks.
  const anchor=group.userData.routeOrigin as THREE.Vector3
  group.position.x=anchor.x+(here.x-base.x)*c-(here.y-base.y)*s
  group.position.y=anchor.y+(here.x-base.x)*s+(here.y-base.y)*c
  group.rotation.z=route.yaw
  cars.forEach((car,i)=>{
    const centre=(i+.5-cars.length/2)*span
    const p=carPose(route.path,distance+centre,span)
    car.rotation.z=p.yaw
    car.position.set((p.x-here.x-centre*Math.cos(p.yaw))/scale,(p.y-here.y-centre*Math.sin(p.yaw))/scale,0)
  })
}
