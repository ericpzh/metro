"""Fit Station Designer passengers to handlebars, saddle and pedals in world metres."""
import sys
from pathlib import Path
import bpy
from mathutils import Vector, Matrix
from math import pi, sqrt
sys.path.insert(0,str(Path('tools/blender-anime/py').resolve()))
from common import (MODEL_PUBLIC_ROOT, load_game_manifest, get_body_def,
                    create_canonical_armature, import_anpm_as_mesh_object)


def hinge(a,b,upper,lower,pole):
    axis = (b-a).normalized()
    length = (b-a).length
    tangent = (pole-axis*pole.dot(axis)).normalized()
    projection = (length**2+upper**2-lower**2)/(2*length)
    return a+axis*projection+tangent*sqrt(max(.00001,upper**2-projection**2))


def passenger(root,bike):
    """Keep the source avatar intact. Only pose its bones and fit a helmet."""
    manifest = load_game_manifest()
    body,look,cut = ('woman','street-hoodie','F02') if bike else ('man','commuter','M02')
    arm = create_canonical_armature(get_body_def(manifest,body),'Passenger')
    arm.parent = root
    costume = next(v for v in manifest['outfitMeshes'] if v['body']==body and v['outfitId']==look)
    hair = next(v for v in manifest['hairs'] if v['body']==body and v['code']==cut and not v['hatCompressed'])
    for name,entry in [('rider',costume),('hair',hair)]:
        m=bpy.data.materials.new(name)
        m.use_nodes=True
        m.diffuse_color = (1,1,1,1) if name=='rider' else (.038,.022,.024,1)
        m.roughness=.81
        bs=m.node_tree.nodes.get('Principled BSDF')
        bs.inputs['Base Color'].default_value=m.diffuse_color
        bs.inputs['Roughness'].default_value=.81
        if name=='rider':
            tex=m.node_tree.nodes.new('ShaderNodeTexImage')
            tex.image=bpy.data.images.load(str(MODEL_PUBLIC_ROOT/entry['atlas']))
            tex.image.pack()
            m.node_tree.links.new(tex.outputs['Color'],bs.inputs['Base Color'])
        import_anpm_as_mesh_object(MODEL_PUBLIC_ROOT/entry['mesh'],name,manifest['boneNames'],arm,m)
    # Local figures face -Y. Work in the same coordinates as the vehicle.
    rest=arm.data.bones
    arm.rotation_euler.z=pi
    origin=Vector((0,-.253,1.053) if bike else (0,-.228,.919))
    lean=Matrix.Rotation(-.362 if bike else -.21,3,'X')
    turn=Matrix.Rotation(pi,3,'Z')
    arm.location=origin-rest['Hips'].head_local
    bpy.context.view_layer.update()
    def base(name):
        return turn @ (rest[name].head_local-rest['Hips'].head_local)
    def set_pose(name,pos,rotation):
        bone=arm.pose.bones[name]
        basis=turn @ rotation @ turn @ rest[name].matrix_local.to_3x3()
        bone.matrix=Matrix.Translation(turn @ (pos-arm.location)) @ basis.to_4x4()
        bpy.context.view_layer.update()
    def point(name,next_name,a,b):
        set_pose(name,a,(base(next_name)-base(name)).rotation_difference(b-a).to_matrix())
    set_pose('Chest',origin+lean@base('Chest'),lean)
    set_pose('Head',origin+lean@base('Head'),Matrix.Rotation(-.034,3,'X'))
    for s,side in ((1,'Right'),(-1,'Left')):
        def bend(first,middle,last,a,b,pole):
            first,middle,last=[side+n for n in (first,middle,last)]
            joint=hinge(a,b,(base(first)-base(middle)).length,(base(last)-base(middle)).length,Vector(pole))
            point(first,middle,a,joint)
            point(middle,last,joint,b)
        hip=origin+base(side+'Thigh')
        ankle=Vector((s*.139,-.25+s*.115,.444+s*.103) if bike else (s*.137,.11,.395))
        bend('Thigh','Leg','Foot',hip,ankle,(s*.23,1,.14))
        set_pose(side+'Foot',ankle,Matrix.Identity(3))
        shoulder=origin+lean@base(side+'Arm')
        wrist=Vector((s*.26,.269,1.173))
        bend('Arm','Forearm','Wrist',shoulder,wrist,(s*.39,-.04,-1))
        point(side+'Wrist',side+'Carry',wrist,Vector((s*.273,.333,1.136)))

        for finger in ('Index','Middle','Ring','Little'):
            for part in ('Mid','End'):
                joint=arm.pose.bones[side+finger+part]
                joint.rotation_mode='XYZ'
                joint.rotation_euler.x=.45
    bpy.context.view_layer.update()
    if not bike:
        from shop import oval, pipe, grid
        from math import tau, sin, cos
        head=arm.matrix_world@arm.pose.bones['Head'].head
        def dome(u,v):
            a=u*tau
            t=v*(1.48-.31*sin(a))
            return head+Vector((.142*cos(a)*sin(t),-.012+.151*sin(a)*sin(t),.166+.155*cos(t)))
        grid('Helmet','pale',48,15,dome,True,True).modifiers.new('Shell','SOLIDIFY').thickness=.005
        pipe('trim',[dome(i/48,1) for i in range(48)],.006,closed=True)
        oval('trim',head+Vector((0,.127,.216)),(.114,.065,.007),'Visor')
