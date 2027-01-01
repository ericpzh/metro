using Metro.Build;
using Metro.Sim;
using Metro.View;
using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.App.Views {
    // Resolve contacts after tick interpolation, without changing route/dwell state.
    internal struct AnimeContact {
        public enum Kind { None, Reader, Button, Rail, Stairs, Stand, Phone }
        public Kind Mode;
        public Vector3 Target, Direction;
        public float Amount, Side, Run, Rise, Along, StartY;
        static float Ease(float a, float b, float x) => SmoothStep(0, 1, InverseLerp(a, b, x));
        static void Move(ref PassengerPose p, Vector3 pos) {
            p.X = pos.x; p.Y = pos.z; p.Z = pos.y;
        }

        public static AnimeContact Resolve(ref PassengerPose p, in AnimePersonSpec spec, PassengerSupportResolver support) {
            var result = new AnimeContact();
            var path = p.RidePath;
            bool rail = p.Activity == PassengerActivity.Escalator || p.Activity == PassengerActivity.EscalatorLeft;
            if (path != null && (rail || p.Activity == PassengerActivity.Walk && p.WalkWeight > .5)) {
                bool incline = path.Flight(p.RideProgress, p.RideReverse, out double run, out double rise, out double along, out double z);
                result.Run = (float)run;
                result.Rise = (float)rise;
                result.Along = (float)along;
                result.StartY = (float)(z + p.PresentationOffsetZ);
                if (!rail) {
                    if (incline) result.Mode = Kind.Stairs;
                    return result;
                }
                result.Mode = Kind.Rail;
                float half = path.RailHalfWidth > 0 ? (float)path.RailHalfWidth : (p.RailVariant & 1) == 0 ? .36f : .72f;
                float column = (float)p.RideColumn * (p.RideReverse ? -1 : 1);
                float side = Abs(column) > .01f ? Sign(column) : p.Activity == PassengerActivity.EscalatorLeft ? -1 : 1;
                if (spec.HasHandHeldBag && Abs(column) < .01f)
                    side = AnimeOutfitCatalog.BagSide(spec.BagId) == "right" ? -1 : 1;
                var facing = PassengerAppearance.Rotation(p.Heading);
                var right = facing * Vector3.right;
                path.Sample(p.RideProgress, p.RideReverse, 0, out double x, out double y, out _, out _);
                var centre = new Vector3(
                    (float)(x + p.PresentationOffsetX),
                    (float)p.Z,
                    (float)(y + p.PresentationOffsetY));
                var pos = new Vector3((float)p.X, (float)p.Z, (float)p.Y);
                float lane = side * Max(0, half - (spec.IsChild ? .275f : .355f));
                pos += right * (lane - Vector3.Dot(pos - centre, right));
                Move(ref p, pos);
                float slope = incline ? (float)(rise / run) : 0;
                // 60 mm belt, 1 m above the incline measured along its normal.
                // Anchor on the rail crown beside the rider; AnimeContactRig slides
                // forward along Direction to each body's natural arm reach.
                float height = 1.03f * Sqrt(1 + slope * slope);
                result.Target = centre + right * (side * half) + Vector3.up * height;
                result.Direction = (facing * Vector3.forward + Vector3.up * slope).normalized;
                result.Side = side;
                // A bag already carried on the outside must stay below the belt.
                if (spec.HasHandHeldBag && (AnimeOutfitCatalog.BagSide(spec.BagId) == "right") == (side > 0))
                    return result;
                result.Amount = Ease(0, .5f, (float)(Min((float)p.RideProgress, 1 - (float)p.RideProgress) * path.Length));
                return result;
            }

            if (support == null) return result;
            if (p.Activity == PassengerActivity.Walk || p.Activity == PassengerActivity.Queue || p.Activity == PassengerActivity.Wait)
                p.Z = support.DeckTop(p.X, p.Y, p.Z);
            var module = support.Interaction(p.InteractionId);
            if (module == null) return result;
            var rot = ModulePlacement.Rotation(module.Facts);
            var origin = new Vector3(module.X + .5f, module.Z + 1, module.Y + .5f) + ModulePlacement.AnchorOffset(module.Facts);
            var shift = new Vector3((float)p.PresentationOffsetX, (float)p.PresentationOffsetZ, (float)p.PresentationOffsetY);
            if (module.Type == "gate")
                origin = ModulePlacement.ResolveOffset(module, new Vector3(.5f, .5f, 1), support.Index) + shift;
            var world = new Vector3((float)p.X, (float)p.Z, (float)p.Y);
            var local = Quaternion.Inverse(rot) * (world - origin);
            float time = (float)p.ActivitySeconds;
            if (module.Type == "gate") {
                float dir = p.GateDirection != 0 ? Sign(p.GateDirection) : Sign(Vector3.Dot(rot * Vector3.forward, PassengerAppearance.Rotation(p.Heading) * Vector3.forward));
                float travel = dir * local.z;
                if (Abs(travel) > 1.5f) return result;
                // The front passenger starts reaching while queuing. Keep the same
                // prop, approach face and stand-off when the server admits them.
                bool qr = p.Activity == PassengerActivity.Qr || (p.Activity != PassengerActivity.Card &&
                    Metro.Sim.StationServiceRuntime.IdentityUnit(p.SimId, 0x23ad) < .4);
                bool modern = module.Config.Text("variant") == "new";
                // reader-sticker and gate-qr-window centres from gate.glb and gate-new.glb.
                float depth = modern ? (qr ? .5934f : .458f) : (qr ? .7495f : .68224f);
                float height = modern ? (qr ? .98528f : 1.03181f) : (qr ? .688f : .845f);
                float laneWeight = Ease(1.5f, .72f, Abs(travel));
                // Close the last six centimetres toward the reader only during
                // payment, then centre the body in the .70 m clear passage.
                float approach = Ease(-1.4f, -.72f, travel) * Ease(-.12f, -.52f, travel);
                local.x = Lerp(local.x, .15f - .06f * approach, laneWeight);
                // The queue head stops at -.65. Leave room for a bent arm at the reader.
                float reach = Ease(-1.19f, -.72f, travel) * Ease(-.14f, -.52f, travel);
                float back = (depth + .24f - .65f) * Ease(-1.55f, -.65f, travel) * Ease(.55f, -.65f, travel);
                local.z -= dir * back;
                Move(ref p, origin + rot * local);
                var facing = rot * Vector3.forward * dir;
                float yaw = Atan2(facing.z, facing.x);
                p.Heading += DeltaAngle((float)p.Heading * Rad2Deg, yaw * Rad2Deg) * Deg2Rad * laneWeight;
                result.Mode = qr ? Kind.Phone : Kind.Reader;
                result.Amount = reach;
                result.Side = -dir;
                // Local +Z of reader-sticker / gate-qr-window in the exported gate GLBs,
                // converted from station Z-up to Unity Y-up. Direction is a plane normal.
                result.Direction = rot * (modern ? new Vector3(0, .9427645f, -dir * .3334593f)
                    : qr ? Vector3.back * dir : new Vector3(0, .5910622f, -dir * .806626f));
                result.Target = origin + rot * new Vector3(-.35f, height, -dir * depth)
                    + result.Direction * (qr ? .08f : .016f);
            } else if (module.Type == "lift") {
                float k = module.Config.Number("size", 2) == 3 || module.Config.Text("size") == "large" ? 1.5f : 1;
                double ox = k - 0.5, oy = k - 0.5;
                if (module.Axis != 0) StationBlockAxis.RotateLocal(module.Axis / 90.0, ox, oy, out ox, out oy);
                origin = new Vector3(
                    module.X + 0.5f + (module.HasRailOffset ? (float)module.RailOffsetX : 0f) + (float)ox + shift.x,
                    world.y,
                    module.Y + 0.5f + (module.HasRailOffset ? (float)module.RailOffsetY : 0f) + (float)oy + shift.z);
                local = Quaternion.Inverse(rot) * (world - origin);
                // The car transform is at the underside of the floor slab.
                // Stay on the granite as the rider crosses the sill.
                local.y = VerticalModuleViews.CabinFloorSurface * Ease(.83f * k, .64f * k, Abs(local.z));
                p.Z += local.y;
                if (p.Activity != PassengerActivity.Lift) return result;
                result.Mode = Kind.Stand;
                // The first rider has a centre slot. Children use the lower,
                // angled bank and step across only when the aisle is within reach.
                bool accessible = local.x < 0 || spec.IsChild && p.LiftButton < 8;
                float range = (accessible && spec.IsChild ? .92f : .72f) * k;
                if (!VerticalModuleViews.FloorButton(k, p.LiftButtonCount, p.LiftButton, accessible, out var button)) return result;
                float side = accessible ? -1 : 1;
                var toPanel = button - local;
                toPanel.y = 0;
                if (toPanel.sqrMagnitude > range * range || time >= 2.4f) return result;
                float amount = Ease(0, .7f, time) * Ease(2.4f, 1.6f, time);
                var stand = button - toPanel.normalized * (spec.IsChild ? .32f : .39f);
                stand.y = local.y;
                stand.z = Clamp(stand.z, -.43f * k, .43f * k);
                Move(ref p, origin + rot * Vector3.Lerp(local, stand, amount));
                var forward = rot * (button - stand);
                float turn = Atan2(forward.z, forward.x) + side * .26f;
                p.Heading += DeltaAngle((float)p.Heading * Rad2Deg, turn * Rad2Deg) * Deg2Rad * amount;
                result.Mode = Kind.Button;
                result.Direction = rot * new Vector3(side, accessible ? -.29f : .05f, -.16f).normalized;
                result.Side = side;
                result.Amount = amount;
                float press = Ease(.88f, 1.1f, time) * Ease(1.58f, 1.32f, time);
                result.Target = origin + rot * button - result.Direction * (.035f * (1 - press));
            } else if (module.Type == "vending" || module.Type == "tvm") {
                bool vend = module.Type == "vending";
                string variant = module.Config.Text("variant");
                bool wide = variant == "wide", wall = variant == "recharge-wall", recharge = variant == "recharge";
                float depth = vend ? wide ? .8f : .732f : wall ? 1 : recharge ? .56f : .6f;
                var pivot = ModulePlacement.ResolveOffset(module, new Vector3(.5f, 1 - depth / 2, 1), support.Index) + shift;
                float beat = Repeat(Max(0, time - 1.1f), 1.55f);
                int key = Clamp(FloorToInt((time - 1.1f) / 1.55f), 0, 4);
                // VendingModel keypad, including the fourth column confirmation key.
                // Slide between keys while the index is lifted. Leave the
                // fingertip still during the press itself.
                int previous = Max(0, key - 1);
                float slide = time >= 8.85f ? 1 : Ease(0, .36f, beat);
                float column = Lerp((previous + p.SimId) % 3, key == 4 ? 3 : (key + p.SimId) % 3, slide);
                float row = Lerp(previous % 3, key == 4 ? 2 : key % 3, slide);
                var face = vend ? new Vector3((wide ? 1.2925f : .2655f) + (column - 1.5f) * .036f,
                    1.047f - row * .032f, -depth / 2 - .004f)
                    : wall ? new Vector3(0, 1.443f, .256f) : recharge ? new Vector3(0, 1.528f, -.066f)
                    : new Vector3(-.1016f, 1.109f, -.2056f);
                bool screen = !vend && !wall && !recharge;
                if (screen) {
                    float offsetY = Lerp(Cos(previous * 1.7f), Cos(key * 1.7f), slide) * .04f;
                    face += new Vector3(-Lerp(Sin(previous * 2.1f), Sin(key * 2.1f), slide) * .05f, offsetY, .32f * offsetY);
                }
                result.Mode = Kind.Button;
                result.Amount = Ease(.28f, 1.26f, time) * Ease(9.24f, 8.3f, time);
                result.Side = vend ? 1 : -1;
                result.Direction = rot * (wall ? Vector3.back : screen ? new Vector3(0, -.32f, 1).normalized : Vector3.forward);
                var tip = pivot + rot * face;
                float press = time >= 8.85f ? 0 : Ease(.36f, .56f, beat) * Ease(.94f, .69f, beat);
                result.Target = tip - result.Direction * (.043f * (1 - press));
                // Anchor to the panel, never to the moving key or the tilted normal.
                var forward = rot * (wall ? Vector3.back : Vector3.forward);
                float gap = Vector3.Dot(pivot - world, forward) + (wall ? -.256f : screen ? -.2056f : face.z);
                float stand = screen ? .42f : spec.IsChild ? .34f : .41f;
                Move(ref p, world + forward * (gap - stand));
            }
            return result;
        }
    }
}
