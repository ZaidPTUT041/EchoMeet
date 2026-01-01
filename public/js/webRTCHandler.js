import * as wss from "./wss.js";
import * as constants  from "./constants.js";
import * as ui from "./ui.js";  
import * as store from './store.js';

let connectedUserDetails;
let peerConnection;
let dataChannel;


const defaultConstraints = {
    audio: true,
    video: true,
};

const configuration = {
    iceServers: [
        {
            urls: 'stun:stun.l.google.com:19302'
        }
    ]
};

export const getLocalPreview = () => {
    navigator.mediaDevices
     .getUserMedia(defaultConstraints)
     .then((stream) => {
        ui.updateLocalVideo(stream);
        store.setLocalStream(stream);
     })
     .catch((err) => {
        console.log("error occured when trying to get an access to camera");
        console.log(err);
    });
};

const createPeerConnecton = () => {
    peerConnection = new RTCPeerConnection(configuration);

    dataChannel = peerConnection.createDataChannel('chat');

    peerConnection.ondatachannel = (event) => {
        const dataChannel = event.channel;

        dataChannel.onopen = () => {
            console.log('peer connection is ready to receive data channel messages');
        }

        dataChannel.onmessage = (event) => {
            console.log('message came from data channel');
            const message = JSON.parse(event.data); 
            ui.appendMessage(message);
        }
    };

    peerConnection.onicecandidate = (event) => {
        console.log('getting ice candidates from stun server');
        if (event.candidate) {
            // send our ice cndidates to other peer
            wss.sendDataUsingWebRTCSignaling({
                connectedUserSocketId: connectedUserDetails.socketId,
                type: constants.webRTCSignaling.ICE_CANDIDATE,
                candidate: event.candidate,
            });
        }
    };

    peerConnection.onconnectionstatechange = () => {
        if (peerConnection.connectionState === 'connected'){
            console.log('successsfully connected with other peer');
        }
    };

    // receiving tracks 
    const remoteStream = new MediaStream();
    store.setRemoteStream(remoteStream);
    ui.updateRemoteVideo(remoteStream);

    peerConnection.ontrack = () => {
        remoteStream.addTrack(event.track);
    }

    // add our stream to peer connection 
    if (connectedUserDetails.callType === constants.callType.VIDEO_PERSONAL_CODE){
        const localStream = store.getState().localStream;

        for (const track of localStream.getTracks()) {
            peerConnection.addTrack(track,localStream);
        }
    }

};

export const sendMessageUsingDataChannel = (message) => {
    const stringifiedMessage = JSON.stringify(message);
    dataChannel.send(stringifiedMessage);
}

export const sendPreOffer = (callType,calleePersonalCode) => {
    connectedUserDetails = {
        callType,
        socketId: calleePersonalCode
    }

    if (callType === constants.callType.CHAT_PERSONAL_CODE || callType === constants.callType.VIDEO_PERSONAL_CODE) {
        const data = {
          callType,
          calleePersonalCode
        };  
        ui.showCallingDialog(callingDialogRejectCallHandler);
        wss.sendPreOffer(data);
    }
};

export const handlePreOffer = (data) => {
   const { callType, callerSocketId } = data;

    connectedUserDetails = {
      socketId: callerSocketId,
      callType,
    };

    if ( 
        callType === constants.callType.CHAT_PERSONAL_CODE || callType === constants.callType.VIDEO_PERSONAL_CODE
    ) {
        console.log("showing call dialog ")
        ui.showIncomingCallDialog(callType, acceptCallHandler, rejectCallHandler);
    }
};

const acceptCallHandler = () => {
    console.log("call accepted");
    createPeerConnecton();
    sendPreOfferAnswer(constants.preOfferAnswer.CALL_ACCEPTED);
    ui.showCallElements(connectedUserDetails.callType);
};

const rejectCallHandler = () => {
    console.log("call rejected");
    sendPreOfferAnswer(constants.preOfferAnswer.CALL_REJECTED);
};

const callingDialogRejectCallHandler = () => {
    console.log("Rejecting the call");
};

const sendPreOfferAnswer = (preOfferAnswer) => {
    const data = {
        callerSocketId: connectedUserDetails.socketId,
        preOfferAnswer
    }
    ui.removeAllDialog();
    wss.sendPreOfferAnswer(data);
};

export const handlePreOfferAnswer = (data) => {
    const { preOfferAnswer } = data;
    ui.removeAllDialog();

    if (preOfferAnswer  === constants.preOfferAnswer.CALLEE_NOT_FOUND) {
        ui.showInfoDialog(preOfferAnswer);
        // show dialog that callee has not been found  
    }

    if (preOfferAnswer === constants.preOfferAnswer.CALL_UNAVAILABLE) {
        ui.showInfoDialog(preOfferAnswer);
        // show dialog that callee is not able to connect   
    }

    if (preOfferAnswer === constants.preOfferAnswer.CALL_REJECTED) {
        ui.showInfoDialog(preOfferAnswer);
        // show dialog that call is rejected by the callee
    }

    if (preOfferAnswer === constants.preOfferAnswer.CALL_ACCEPTED) {
        ui.showCallElements(connectedUserDetails.callType);
        createPeerConnecton();
        sendWebRTCOffer();
        // send webRTC offer  
    }
};

const sendWebRTCOffer = async () => {
    const offer = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);
    wss.sendDataUsingWebRTCSignaling({
        connectedUserSocketId: connectedUserDetails.socketId,
        type: constants.webRTCSignaling.OFFER,
        offer: offer,
    });
};

export const handleWebRTCOffer = async (data) => {
    await peerConnection.setRemoteDescription(data.offer);
    const answer = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(answer);
    wss.sendDataUsingWebRTCSignaling({
        connectedUserSocketId: connectedUserDetails.socketId,
        type: constants.webRTCSignaling.ANSWER,
        answer: answer,
    });
};

export const handleWebRTCAnswer = async (data) => {
    console.log("handling webRTC Answer");
    await peerConnection.setRemoteDescription(data.answer);
};

export const handleWebRTCCandidate = async (data) => {
    console.log("handling incoming webRTC candidates");
    try {
        await peerConnection.addIceCandidate(data.candidate);
    } catch (err) {
        console.error("error occured when trying to add received ice candidate",err);
    }
};

let screenSharingStream;

export const switchBetweenCameraAndScreenSharing = async (screenSharingActive) => {
    if (screenSharingActive) {
        const localStream = store.getState().localStream;
        const senders = peerConnection.getSenders();

        const sender = senders.find((sender) => {
            return (sender.track.kind === localStream.getVideoTracks()[0].kind);
        });

        if (sender) {
            sender.replaceTrack(localStream.getVideoTracks()[0]);
        }

        // stop screen sharing stream 

        store.getState().screenSharingStream.getTracks().forEach((track) => track.stop());

        store.setScreenSharingActive(!screenSharingActive);
        ui.updateLocalVideo(localStream);
                                                                                        
    } else {
        console.log("switching for screen sharing");
        try {
            screenSharingStream = await navigator.mediaDevices.getDisplayMedia({
                video: true
            });
            store.setScreenSharingStream(screenSharingStream);

            // replace track which sender is sending
            const senders = peerConnection.getSenders();

            const sender = senders.find((sender) => {
                return (sender.track.kind === screenSharingStream.getVideoTracks()[0].kind);
            });

            if (sender) {
                sender.replaceTrack(screenSharingStream.getVideoTracks()[0]);
            }

            store.setScreenSharingActive(!screenSharingActive);

            ui.updateLocalVideo(screenSharingStream);

        } catch (err) {
            console.error('error occured when trying to get screen sharing stream',err.name,err.message);
        }
    }
};

export const handleHangUp = () => {
    console.log('Hanging up the call');
    
    // Notify other peer about hang up BEFORE closing connection
    if (connectedUserDetails && connectedUserDetails.socketId) {
        wss.sendUserHangedUp({
            connectedUserSocketId: connectedUserDetails.socketId
        });
    }
    
    // Close peer connection
    if (peerConnection) {
        peerConnection.close();
        peerConnection = null;
    }
    
    // Close data channel
    if (dataChannel) {
        dataChannel.close();
        dataChannel = null;
    }
    
    // Stop screen sharing if active
    if (store.getState().screenSharingActive) {
        const screenSharingStream = store.getState().screenSharingStream;
        if (screenSharingStream) {
            screenSharingStream.getTracks().forEach((track) => track.stop());
        }
        store.setScreenSharingActive(false);
    }
    
    // Reset UI to initial state
    if (connectedUserDetails) {
        ui.updateUIAfterHangUp(connectedUserDetails.callType);
    }
    
    // Reset connected user details
    connectedUserDetails = null;
};

export const handleUserHangedUp = () => {
    console.log('Other user hanged up');
    
    // Re-enable local stream tracks if they were disabled
    const localStream = store.getState().localStream;
    if (localStream) {
        localStream.getAudioTracks().forEach(track => {
            track.enabled = true;
        });
        localStream.getVideoTracks().forEach(track => {
            track.enabled = true;
        });
    }
    
    // Close peer connection
    if (peerConnection) {
        peerConnection.close();
        peerConnection = null;
    }
    
    // Close data channel
    if (dataChannel) {
        dataChannel.close();
        dataChannel = null;
    }
    
    // Stop screen sharing if active
    if (store.getState().screenSharingActive) {
        const screenSharingStream = store.getState().screenSharingStream;
        if (screenSharingStream) {
            screenSharingStream.getTracks().forEach((track) => track.stop());
        }
        store.setScreenSharingActive(false);
        
        // Switch back to camera if screen sharing was active
        if (localStream) {
            ui.updateLocalVideo(localStream);
        }
    }
    
    // Reset UI to initial state
    if (connectedUserDetails) {
        ui.updateUIAfterHangUp(connectedUserDetails.callType);
    }
    
    // Reset connected user details
    connectedUserDetails = null;
    
    // Show info dialog
    ui.showInfoDialog('Other user hanged up the call');
};