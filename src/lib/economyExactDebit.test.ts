import {describe,expect,it} from 'vitest';
import {buyOrEquipOutfit,freshGame,upgradeMuscle,upgradeMuscleZone,type Muscle,type Outfit} from './game';
import {ZONE_IDS,ZONE_POINT_COST,zoneLevelsForGame} from './muscleZones';
import {parseProfile,type Profile} from './progression';

const player=(coins:number):Profile=>({xp:0,coins,workouts:[],game:{...freshGame(),created:true}});
const purchases=[
  {name:'muscle',price:25,apply:(p:Profile)=>upgradeMuscle(p,'arms' as Muscle)},
  {name:'zone',price:ZONE_POINT_COST,apply:(p:Profile)=>upgradeMuscleZone(p,ZONE_IDS[0])},
  {name:'outfit',price:60,apply:(p:Profile)=>buyOrEquipOutfit(p,'ember' as Outfit)},
];
describe('BF-103 exact debit, including readable legacy balances',()=>{
  for(const item of purchases){
    it(item.name+' refuses an unrepresentable debit without changing ownership or progress',()=>{
      for(const value of [1e20,Number.MAX_VALUE]){
        const original=player(value),p=parseProfile(JSON.parse(JSON.stringify(original)));
        expect(p.coins).toBe(value);
        expect(value-item.price).toBe(value);
        const before=JSON.stringify(p);
        expect(item.apply(p)).toBe(p);
        expect(JSON.stringify(p)).toBe(before);
      }
    });
    it(item.name+' refuses a rounded nonzero debit',()=>{
      // Find a binary64 magnitude where the debit is nonzero but not the price.
      const balance=[2**54,2**55,2**56,2**57,2**58,2**59].find(v=>v-(v-item.price)!==item.price&&v-(v-item.price)>0);
      expect(balance).toBeDefined();
      const p=player(balance!);
      expect(item.apply(p)).toBe(p);
    });
    it(item.name+' allows exact integer and representable fractional legacy payments',()=>{
      for(const balance of [item.price,item.price+0.5,item.price+1,Number.MAX_SAFE_INTEGER]){
        const p=player(balance),before=JSON.stringify(p),paid=item.apply(p);
        expect(paid).not.toBe(p);
        expect(paid.coins).toBe(balance-item.price);
        expect(p.coins-paid.coins).toBe(item.price);
        expect(JSON.stringify(p)).toBe(before);
        const readback=parseProfile(JSON.parse(JSON.stringify(paid)));
        expect(readback.coins).toBe(paid.coins);
        expect(readback.game).toEqual(paid.game);
      }
    });
    it(item.name+' retains rejected balances and insufficient funds',()=>{
      for(const balance of [NaN,Infinity,-Infinity,-1,item.price-1]){
        const p=player(balance);expect(item.apply(p)).toBe(p);
      }
    });
  }
  it('still equips an already owned outfit for free at a large readable legacy balance',()=>{
    const p=player(1e20);
    p.game.ownedOutfits=['base','ember'];
    const equipped=buyOrEquipOutfit(p,'ember');
    expect(equipped.coins).toBe(p.coins);
    expect(equipped.game.outfit).toBe('ember');
    expect(equipped.game.ownedOutfits).toEqual(p.game.ownedOutfits);
    expect(buyOrEquipOutfit(equipped,'ember')).toBe(equipped);
  });
  it('does not migrate regional progress on an inexact debit',()=>{
    const p=player(1e20),before=zoneLevelsForGame(p.game);
    expect(before).not.toBeNull();
    expect(upgradeMuscleZone(p,ZONE_IDS[0])).toBe(p);
    expect(p.game.zoneProgress).toBeUndefined();
    expect(zoneLevelsForGame(p.game)).toEqual(before);
  });
});

// BigInt is an independent integer oracle only; production save format stays Number.
it('agrees with exact integer subtraction across all configured paid prices',()=>{
  const all=[
    ...Array.from({length:5},(_,level)=>({price:25+25*level,apply:(coins:number)=>{
      const p=player(coins);p.game.muscles.arms=level;
      return {p,next:upgradeMuscle(p,'arms')};
    }})),
    {price:ZONE_POINT_COST,apply:(coins:number)=>{const p=player(coins);return {p,next:upgradeMuscleZone(p,ZONE_IDS[0])}}},
    ...(['ember','steel'] as const).map(outfit=>({price:outfit==='ember'?60:100,apply:(coins:number)=>{
      const p=player(coins);return {p,next:buyOrEquipOutfit(p,outfit)};
    }})),
  ];
  const balances=new Set([0,24,25,26,59,60,61,99,100,101,Number.MAX_SAFE_INTEGER,Number.MAX_VALUE]);
  for(let exponent=0;exponent<=1023;exponent++){
    const power=2**exponent;balances.add(power);
    if(exponent>=53){balances.add(power-2**(exponent-53));balances.add(power+2**(exponent-52))}
  }
  let checks=0;
  for(const item of all){
    for(const balance of balances){
      const {p,next}=item.apply(balance);
      const mathematical=BigInt(balance)-BigInt(item.price);
      const rounded=Number(mathematical);
      const exact=mathematical>=0n&&Number.isFinite(rounded)&&BigInt(rounded)===mathematical;
      if(exact){expect(next).not.toBe(p);expect(BigInt(next.coins)).toBe(mathematical)}
      else{expect(next).toBe(p)}
      expect(p.coins).toBe(balance);checks++;
    }
  }
  expect(checks).toBe(all.length*balances.size);
  expect(checks).toBeGreaterThan(20000);
  console.log('BF103_EXACT_DEBIT_ORACLE',JSON.stringify({prices:all.length,balances:balances.size,checks}));
});
