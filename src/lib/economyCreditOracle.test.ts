import { expect, it } from 'vitest';
import { ECONOMY_V1, exactRewardBalance } from './economyRules';
const bits=new DataView(new ArrayBuffer(8));
function units(n:number):bigint{
  bits.setFloat64(0,n,false);
  const hi=bits.getUint32(0,false),lo=bits.getUint32(4,false);
  const exponent=(hi>>>20)&2047;
  const fraction=(BigInt(hi&0xfffff)<<32n)|BigInt(lo);
  if(exponent===0)return fraction;
  return ((1n<<52n)|fraction)<<BigInt(exponent-1);
}
function numberAt(high:number,low:number):number{
  bits.setUint32(0,high,false);bits.setUint32(4,low,false);return bits.getFloat64(0,false);
}
it('compares exact binary64 reward arithmetic with integer units of 2^-1074',()=>{
  const balances=new Set([0,Number.MIN_VALUE,Number.MAX_VALUE,0.1,0.25,0.5,1.5,Number.MAX_SAFE_INTEGER]);
  for(let exponent=1;exponent<2047;exponent++){
    const hi=exponent<<20;
    balances.add(numberAt(hi,0));balances.add(numberAt(hi,1));balances.add(numberAt(hi-1,0xffffffff));
  }
  const rewards=new Set(Object.values(ECONOMY_V1.rewards).flatMap(r=>[r.xp,r.coins]));
  let comparisons=0;
  for(const balance of balances)for(const reward of rewards){
    const sum=balance+reward;
    const exact=Number.isFinite(sum)&&units(sum)===units(balance)+units(reward);
    const actual=exactRewardBalance(balance,reward);
    expect(actual).toBe(exact?sum:null);comparisons++;
  }
  for(const balance of [NaN,Infinity,-Infinity,-1])expect(exactRewardBalance(balance,10)).toBeNull();
  for(const amount of [NaN,Infinity,-1,0.5,Number.MAX_SAFE_INTEGER+1])expect(exactRewardBalance(0,amount)).toBeNull();
  expect(comparisons).toBeGreaterThan(40000);
  console.log('BF103_EXACT_CREDIT_ORACLE',JSON.stringify({balances:balances.size,awards:rewards.size,comparisons}));
});
