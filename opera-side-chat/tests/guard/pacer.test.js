import { Pacer } from '../../extension/src/guard/pacer.js';

test('paces page loads per site', async () => {
  let clock = 1_000_000;
  const slept = [];
  const pacer = new Pacer({ now: () => clock, sleep: async (ms) => { slept.push(ms); clock += ms; }, random: () => 0.5 });
  await pacer.wait('kijiji.ca');
  await pacer.wait('kijiji.ca');
  await pacer.wait('amazon.ca');
  clock += 10_000;
  await pacer.wait('kijiji.ca');
  expect(slept).toEqual([4000]);
});
