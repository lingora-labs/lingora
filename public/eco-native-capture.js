// QA only: continuous mic PCM, never turn-based recordings or recognition.
class EcoNativeCapture extends AudioWorkletProcessor {
  constructor(){super();this.buf=new Float32Array(1024);this.n=0}
  process(inputs){
    const input=inputs[0]?.[0];
    if(input) for(const x of input){this.buf[this.n++]=x;if(this.n===this.buf.length){this.port.postMessage(this.buf);this.n=0}}
    return true
  }
}
registerProcessor('eco-native-capture',EcoNativeCapture);
