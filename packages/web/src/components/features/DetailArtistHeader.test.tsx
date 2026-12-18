import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import DetailArtistHeader from './DetailArtistHeader';

const artist = { name: 'M83', photo: 'https://img.test/m83.jpg' } as never;

function renderHeader() {
  return render(
    <DetailArtistHeader
      artistName="M83"
      subtitle={null}
      primaryArtist={artist}
      stageColor="#ff0000"
      setArtist="M83"
    />,
  );
}

describe('DetailArtistHeader', () => {
  it('marks the photo decorative because the name sits beside it', () => {
    const { container } = renderHeader();
    expect(container.querySelector('img')).toHaveAttribute('alt', '');
  });

  it('drops a broken photo through state and keeps the name', () => {
    const { container } = renderHeader();
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('M83')).toBeInTheDocument();
  });

  it('requests the 320 px Spotify variant, retries the original once, then drops the photo', () => {
    const big = 'https://i.scdn.co/image/ab6761610000e5eb0123';
    const { container } = render(
      <DetailArtistHeader
        artistName="M83"
        subtitle={null}
        primaryArtist={{ name: 'M83', photo: big } as never}
        stageColor="#ff0000"
        setArtist="M83"
      />,
    );
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://i.scdn.co/image/ab676161000051740123');
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toHaveAttribute('src', big);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
  });
});
