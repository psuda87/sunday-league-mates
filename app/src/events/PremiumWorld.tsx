import type { ComponentProps } from 'react';
import WorldApp from '../demo/App';
import PremiumEvents from './PremiumEvents';
import { usePremiumEvents } from './usePremiumEvents';
import type { SessionManager } from '../auth/sessionManager';
import { RatingProvider } from '../rating/RatingProvider';
import { BadgesProvider } from '../badges/BadgesProvider';
import { MotivationProvider } from '../motivation/MotivationProvider';
import { OPEN_BELL_EVENT } from '../notifications/shared';

export default function PremiumWorld({manager,userId,...props}:ComponentProps<typeof WorldApp>&{manager:SessionManager;userId:string}){
  const data=usePremiumEvents(manager,userId);
  return <RatingProvider manager={manager} userId={userId}><BadgesProvider manager={manager} userId={userId}><MotivationProvider manager={manager} userId={userId} onRate={id=>{window.dispatchEvent(new Event(OPEN_BELL_EVENT));void data.open(id);}}><WorldApp {...props} eventsView={(onGroups,onOwnProfile)=><PremiumEvents manager={manager} data={data} userId={userId} onGroups={onGroups} onOwnProfile={onOwnProfile}/>} liveEvents={{canCreate:data.organizers.length>0&&!data.error,onCreate:data.beginCreate,onEnter:()=>{data.back();void data.refresh();}}}/></MotivationProvider></BadgesProvider></RatingProvider>;
}
