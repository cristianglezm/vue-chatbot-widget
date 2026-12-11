<template>
  <div class="processing-message-container" role="status" aria-label="assistant is typing">
    <div class="bouncing-dots">
      <div class="dot" />
      <div class="dot" />
      <div class="dot" />
    </div>
  </div>
</template>

<script setup>
/**
 * The three bouncing dots that say that the assistant is working on an answer and has not written any of it yet.
 *
 * @component TypingIndicator
 */
</script>

<style scoped>
    .processing-message-container{
        display: flex;
        flex-flow: row nowrap;
        justify-content: center;
        padding: 10px;
        box-shadow: inset 0px 2px 8px 2px var(--cw-lightgreen);
        border-radius: 2em;
        width: 50px;
        height: 25px;
        box-sizing: content-box;
    }
    .bouncing-dots{
        display: flex;
        justify-content: space-between;
        width: 30px;
        position: relative;
        bottom: -20px;
    }
    .dot{
        width: 7.5px;
        height: 7.5px;
        background-color: var(--cw-lightgreen);
        border-radius: 50%;
        animation: bounce 1.5s infinite;
    }
    .dot:nth-child(1) {
        animation-delay: 0s;
    }
    .dot:nth-child(2) {
        animation-delay: 0.3s;
    }
    .dot:nth-child(3) {
        animation-delay: 0.6s;
    }
    @keyframes bounce{
        0%, 100% {
            transform: translateY(0);
        }
        50% {
            transform: translateY(-20px);
        }
    }
    @media (prefers-reduced-motion: reduce){
        .dot{
            animation: none;
        }
    }
</style>
