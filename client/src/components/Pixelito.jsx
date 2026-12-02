import { useEffect, useRef, useState } from 'react';
import pixelitoSvg from '../assets/pixelito.svg?raw';

const ERROR_HOLD_MS = 1500;
const BLINK_MS = 170;

export default function Pixelito({ size = 'compact', error = false, followCursor = true }) {
  const figureRef = useRef(null);
  const errorTimerRef = useRef(null);
  const blinkTimerRef = useRef(null);
  const currentExpression = useRef('normal');
  const currentTurn = useRef('front');
  const credentialFocused = useRef(false);
  const credentialHovered = useRef(false);
  const errorActive = useRef(error);
  const [expression, setExpression] = useState('normal');
  const [turn, setTurn] = useState('front');

  useEffect(() => {
    const settleExpression = () => {
      errorActive.current = false;
      currentExpression.current = 'normal';
      setExpression('normal');
    };

    if (!error) {
      window.clearTimeout(errorTimerRef.current);
      window.clearTimeout(blinkTimerRef.current);
      if (errorActive.current || currentExpression.current === 'error' || currentExpression.current === 'blink') {
        settleExpression();
      }
      errorActive.current = false;
      return undefined;
    }

    errorActive.current = true;
    currentExpression.current = 'error';
    setExpression('error');
    errorTimerRef.current = window.setTimeout(() => {
      currentExpression.current = 'blink';
      setExpression('blink');
      blinkTimerRef.current = window.setTimeout(settleExpression, BLINK_MS);
    }, ERROR_HOLD_MS);
    return () => {
      window.clearTimeout(errorTimerRef.current);
      window.clearTimeout(blinkTimerRef.current);
    };
  }, [error]);

  useEffect(() => {
    const setMood = (next) => {
      if (currentExpression.current === next) return;
      currentExpression.current = next;
      setExpression(next);
    };

    const setHeadTurn = (next) => {
      if (currentTurn.current === next) return;
      currentTurn.current = next;
      setTurn(next);
    };

    const isCredential = (target) => target instanceof Element
      && Boolean(target.closest('.login-form'))
      && target.matches('.login-form input[type="email"], .login-form input[type="password"]');

    const updateMood = () => {
      if (errorActive.current) setMood('error');
      else setMood(credentialFocused.current || credentialHovered.current ? 'happy' : 'normal');
    };

    const onPointerMove = (event) => {
      credentialHovered.current = isCredential(event.target);
      updateMood();
      if (!followCursor || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

      const figure = figureRef.current;
      if (!figure) return;
      const bounds = figure.getBoundingClientRect();
      const horizontal = (event.clientX - (bounds.left + bounds.width / 2)) / Math.max(bounds.width / 2, 1);
      const vertical = (event.clientY - (bounds.top + bounds.height / 2)) / Math.max(bounds.height / 2, 1);
      const nextTurn = horizontal < -0.16 ? 'left' : horizontal > 0.16 ? 'right' : 'front';
      setHeadTurn(nextTurn);

      // The left-facing source view is mirrored in the SVG, so invert its local X offset.
      const viewDirection = nextTurn === 'left' ? -1 : 1;
      const eyeX = Math.max(-5, Math.min(5, horizontal * 5)) * viewDirection;
      const eyeY = Math.max(-10, Math.min(10, vertical * 10));
      figure.querySelectorAll('[data-eye-follow]').forEach((eye) => {
        eye.setAttribute('transform', `translate(${eyeX.toFixed(2)} ${eyeY.toFixed(2)})`);
      });
    };

    const onPointerOver = (event) => {
      if (!isCredential(event.target)) return;
      credentialHovered.current = true;
      updateMood();
    };

    const onPointerOut = (event) => {
      if (!isCredential(event.target)) return;
      credentialHovered.current = isCredential(event.relatedTarget);
      updateMood();
    };

    const onPointerDown = (event) => {
      credentialFocused.current = isCredential(event.target) && document.activeElement === event.target;
      updateMood();
    };

    const onFocus = (event) => {
      if (!isCredential(event.target)) return;
      credentialFocused.current = true;
      updateMood();
    };

    const onInput = (event) => {
      if (!isCredential(event.target)) return;
      credentialFocused.current = true;
      updateMood();
    };

    const onBlur = (event) => {
      if (!isCredential(event.target)) return;
      credentialFocused.current = isCredential(event.relatedTarget);
      updateMood();
    };

    document.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerover', onPointerOver, true);
    document.addEventListener('pointerout', onPointerOut, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('input', onInput, true);
    document.addEventListener('focusout', onBlur);
    return () => {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('focusout', onBlur);
      window.clearTimeout(errorTimerRef.current);
      window.clearTimeout(blinkTimerRef.current);
    };
  }, [followCursor]);

  return (
    <div
      ref={figureRef}
      className={`pixelito-avatar pixelito-avatar--${size} is-${expression} looks-${turn}`}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: pixelitoSvg }}
    />
  );
}
