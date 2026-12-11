// Energy ESTIMATE for a report. It is never read from the photo: the photo is
// only evidence that the devices were left on. The estimate is plain arithmetic
// on what the reporter typed and the lab's device wattage:
//
//   estimated kWh = watts per device x deviceCount x hoursLeftOn / 1000
//
// "watts per device" comes from the lab's own setting (an admin copies it from
// the device nameplate, see PUT /laboratories/{code}/wattages). When a lab has
// no setting for a device type, these typical defaults are used instead.
const DEFAULT_WATTS = {
  pc_monitor: 150, // one desktop PC with its monitor
  air_conditioner: 900, // one 1 HP aircon unit (larger 2 HP units are about 1,800-2,000 W)
  lights_fans: 40, // one light fixture or one electric fan
  other_electronics: 100, // e.g. one projector or speaker set
  other: 100,
};

const ESTIMATE_BASIS =
  'Estimated kWh = watts per device x deviceCount x hoursLeftOn / 1000. Watts per device is the '
  + "laboratory's nameplate value set by an admin, or a typical default when none is set. "
  + 'This is an estimate, not a meter reading. Photos are evidence only and are not used in the calculation.';

function estimateKwh(wattsPerDevice, deviceCount, hoursLeftOn) {
  if (!wattsPerDevice || !deviceCount || !hoursLeftOn) return 0;
  return Math.round(((wattsPerDevice * deviceCount * hoursLeftOn) / 1000) * 100) / 100;
}

module.exports = { DEFAULT_WATTS, ESTIMATE_BASIS, estimateKwh };
