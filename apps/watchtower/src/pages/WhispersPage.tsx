import { PageTitle } from '../components/ui.tsx';
import { WhispersMap } from '../components/Whispers.tsx';

export const WhispersPage = () => (
  <>
    <PageTitle title="Whispers">The furthest any one person has got in describing each system to one AI tool.</PageTitle>
    <WhispersMap detailed />
  </>
);
